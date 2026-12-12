#!/usr/bin/env ucode

'use strict';

import { readfile, popen, stat, glob, unlink } from 'fs';
import { connect } from 'ubus';
import { cursor } from 'uci';

const VALID_SEC = /^[A-Za-z0-9_]+$/;
const VALID_HOST = /^[A-Za-z0-9._@-]+$/;
const VALID_DNS = /^[0-9a-fA-F.:]+$/;
const VALID_IFACE = /^[A-Za-z0-9_.:-]+$/;
const VALID_UNIT = /^(seconds|minutes|hours|days)$/;
const VALID_SOURCE = /^(network|web|interface|script)$/;

function valid_section(name) {
	return type(name) == 'string' && match(name, VALID_SEC) != null;
}

function get_uptime_sec() {
	const raw = readfile('/proc/uptime');
	return raw ? int(split(raw, ' ')[0]) : 0;
}

function get_paths(u) {
	return {
		rundir: u.get('ddns', 'global', 'ddns_rundir') || '/var/run/ddns',
		logdir: u.get('ddns', 'global', 'ddns_logdir') || '/var/log/ddns',
	};
}

function get_section_pid(rundir, section) {
	const pidraw = readfile(`${rundir}/${section}.pid`);
	const pid = pidraw ? int(trim(pidraw)) : 0;
	if (pid <= 0) return 0;
	const cmd = readfile(`/proc/${pid}/cmdline`);
	if (!cmd || index(cmd, 'dynamic_dns_updater') < 0) return 0;
	return pid;
}

function get_network_ip(netname, is_ipv6) {
	if (!netname || match(netname, VALID_IFACE) == null) return null;
	let ip = null;
	const ub = connect();
	if (ub) {
		const st = ub.call(`network.interface.${netname}`, 'status');
		if (st) {
			if (is_ipv6 && length(st['ipv6-address']) > 0) {
				ip = st['ipv6-address'][0].address;
			} else if (!is_ipv6 && length(st['ipv4-address']) > 0) {
				ip = st['ipv4-address'][0].address;
			}
		}
		ub.disconnect();
	}
	return ip;
}

function get_device_ip(devname, is_ipv6) {
	if (!devname || match(devname, VALID_IFACE) == null) return null;
	const flag = is_ipv6 ? '-6' : '-4';
	const p = popen(`ip ${flag} -o addr show dev "${devname}" scope global 2>/dev/null`);
	if (!p) return null;
	const out = p.read('all') || '';
	p.close();
	const m = is_ipv6
		? match(out, /inet6[ \t]+([0-9a-fA-F:]+)[\/ \t]/)
		: match(out, /inet[ \t]+([0-9.]+)[\/ \t]/);
	return m ? m[1] : null;
}

function get_web_ip(url, is_ipv6) {
	if (!url || match(url, /^https?:\/\/[^'" \t\r\n;`|&$<>]+$/) == null) return null;
	const flag = is_ipv6 ? '-6' : '-4';
	const p = popen(`curl -fsS ${flag} --connect-timeout 4 -m 6 "${url}" 2>/dev/null`);
	if (!p) return null;
	const out = p.read('all') || '';
	p.close();
	const m = is_ipv6
		? match(out, /([0-9a-fA-F]{1,4}:[0-9a-fA-F:]{2,})/)
		: match(out, /([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3})/);
	return m ? m[1] : null;
}

function get_script_ip(script_path, is_ipv6) {
	if (!script_path || match(script_path, /^\/[A-Za-z0-9_.\/-]+$/) == null) return null;
	if (stat(script_path)?.type != 'file') return null;
	const p = popen(`"${script_path}" 2>/dev/null`);
	if (!p) return null;
	const out = trim(p.read('all') || '');
	p.close();
	const m = is_ipv6
		? match(out, /([0-9a-fA-F]{1,4}:[0-9a-fA-F:]{2,})/)
		: match(out, /([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3})/);
	return m ? m[1] : null;
}

function get_wan_ips() {
	const ipv4 = get_network_ip('wan', false);
	const ipv6 = get_network_ip('wan', true) || get_network_ip('wan6', true);
	return { ipv4, ipv6 };
}

function resolve_host_ip(host, dns_server, is_ipv6) {
	if (!host || match(host, VALID_HOST) == null) return null;
	const server = (dns_server && match(dns_server, VALID_DNS) != null) ? dns_server : '223.5.5.5';
	const p = popen(`nslookup "${host}" "${server}" 2>/dev/null`);
	if (!p) return null;
	const out = p.read('all') || '';
	p.close();

	let seen_name = false;
	let found = null;
	for (let line in split(out, '\n')) {
		if (index(line, 'Name:') >= 0) {
			seen_name = true;
			continue;
		}
		if (!seen_name) continue;
		const m = match(line, /Address([ \t]+[0-9]+)?:[ \t]*([0-9a-fA-F.:]+)/);
		if (!m) continue;
		const ip = m[2];
		const is6 = index(ip, ':') >= 0;
		if ((is_ipv6 && is6) || (!is_ipv6 && !is6)) {
			found = ip;
			break;
		}
	}
	return found;
}

function unit_to_seconds(val, unit) {
	const n = int(val || 0);
	if (n <= 0) return 0;
	if (unit == 'days') return n * 86400;
	if (unit == 'hours') return n * 3600;
	if (unit == 'minutes') return n * 60;
	return n;
}

function format_epoch(ep) {
	if (!ep || ep <= 0) return null;
	const t = localtime(int(ep));
	if (!t) return null;
	return sprintf('%04d-%02d-%02d %02d:%02d:%02d', t.year, t.mon, t.mday, t.hour, t.min, t.sec);
}

function mask_log_line(line) {
	let s = line;
	s = replace(s, /(AccessKeyId|Signature|SignatureNonce|password|token|secret)=([^&'" \t\r\n]+)/ig, '$1=***');
	return s;
}

function detect_rule_current_ip(s, wan) {
	const is_ipv6 = (s.use_ipv6 == '1');
	const src = s.ip_source || 'network';
	if (src == 'network') {
		const net = s.ip_network || s.interface || (is_ipv6 ? 'wan6' : 'wan');
		return get_network_ip(net, is_ipv6) || (is_ipv6 ? wan.ipv6 : wan.ipv4);
	}
	if (src == 'interface') {
		return get_device_ip(s.ip_interface || '', is_ipv6);
	}
	if (src == 'web') {
		return get_web_ip(s.ip_url || '', is_ipv6);
	}
	if (src == 'script') {
		return get_script_ip(s.ip_script || '', is_ipv6);
	}
	return is_ipv6 ? wan.ipv6 : wan.ipv4;
}

const methods = {
	get_overview: {
		call: function() {
			const u = cursor();
			u.load('ddns');
			const paths = get_paths(u);
			const wan = get_wan_ips();
			const up = get_uptime_sec();
			const now = time();
			const services = [];

			u.foreach('ddns', 'service', function(s) {
				const name = s['.name'];
				const enabled = (s.enabled == '1');
				const is_ipv6 = (s.use_ipv6 == '1');
				const pid = get_section_pid(paths.rundir, name);
				const lookup_host = s.lookup_host || '';
				const dns_server = s.dns_server || '';
				const use_https = (s.use_https == '1');

				const upd_raw = readfile(`${paths.rundir}/${name}.update`);
				const upd_up = upd_raw ? int(trim(upd_raw)) : 0;
				const last_update = (upd_up > 0 && up >= upd_up) ? format_epoch(now - (up - upd_up)) : null;

				const force_sec = unit_to_seconds(s.force_interval || 72, s.force_unit || 'hours');

				const current_ip = detect_rule_current_ip(s, wan);
				const resolved_ip = enabled && lookup_host ? resolve_host_ip(lookup_host, dns_server, is_ipv6) : null;
				const synced = !!(current_ip && resolved_ip && current_ip == resolved_ip);

				const issues = [];
				if (enabled && !use_https) {
					push(issues, { code: 'http_plaintext', label: '未启用 HTTPS（API 密钥明文传输）' });
				}
				if (enabled && !dns_server) {
					push(issues, { code: 'no_dns_server', label: '未指定校验 DNS（易受 Fake-IP / 本地缓存干扰）' });
				}
				if (enabled && force_sec > 0 && force_sec < 3600) {
					push(issues, { code: 'short_force', label: '强制更新周期过短（< 1 小时，频繁调用 API）' });
				}
				if (enabled && pid == 0) {
					push(issues, { code: 'not_running', label: '已启用但后台进程未运行' });
				}

				push(services, {
					name,
					enabled,
					running: pid > 0,
					pid: pid > 0 ? pid : null,
					service_name: s.service_name || '',
					lookup_host,
					domain: s.domain || '',
					use_ipv6: is_ipv6,
					use_https,
					dns_server,
					interface: s.interface || 'wan',
					ip_source: s.ip_source || 'network',
					ip_network: s.ip_network || 'wan',
					ip_interface: s.ip_interface || '',
					ip_url: s.ip_url || '',
					ip_script: s.ip_script || '',
					check_interval: s.check_interval || '5',
					check_unit: s.check_unit || 'minutes',
					force_interval: s.force_interval || '72',
					force_unit: s.force_unit || 'hours',
					retry_interval: s.retry_interval || '60',
					retry_unit: s.retry_unit || 'seconds',
					current_ip,
					resolved_ip,
					synced,
					last_update,
					issues,
				});
			});

			u.unload('ddns');
			return {
				wan_ipv4: wan.ipv4,
				wan_ipv6: wan.ipv6,
				has_ssl_certs: stat('/etc/ssl/certs')?.type == 'directory',
				timestamp: format_epoch(now),
				services,
			};
		}
	},

	get_service_config: {
		args: { section: 'string' },
		call: function(req) {
			const sec = req.args.section;
			if (!valid_section(sec)) return { ok: false, error: 'Invalid section' };
			const u = cursor();
			u.load('ddns');
			const s = u.get_all('ddns', sec);
			u.unload('ddns');
			if (!s) return { ok: false, error: 'Not found' };
			return {
				ok: true,
				config: {
					name: sec,
					enabled: s.enabled == '1',
					service_name: s.service_name || ((s.update_url || s.update_script) ? '' : 'aliyun.com'),
					update_url: s.update_url || '',
					update_script: s.update_script || '',
					use_ipv6: s.use_ipv6 == '1',
					lookup_host: s.lookup_host || '',
					domain: s.domain || '',
					username: s.username || '',
					password: s.password || '',
					interface: s.interface || 'wan',
					ip_source: s.ip_source || 'network',
					ip_network: s.ip_network || s.interface || 'wan',
					ip_interface: s.ip_interface || '',
					ip_url: s.ip_url || '',
					ip_script: s.ip_script || '',
					dns_server: s.dns_server || '',
					use_https: s.use_https == '1',
					cacert: s.cacert || '',
					check_interval: s.check_interval || '5',
					check_unit: s.check_unit || 'minutes',
					force_interval: s.force_interval || '24',
					force_unit: s.force_unit || 'hours',
					retry_interval: s.retry_interval || '60',
					retry_unit: s.retry_unit || 'seconds',
				}
			};
		}
	},

	save_service: {
		args: {
			section: 'string',
			is_new: false,
			service_name: 'string',
			update_url: 'string',
			update_script: 'string',
			use_ipv6: false,
			lookup_host: 'string',
			domain: 'string',
			username: 'string',
			password: 'string',
			interface: 'string',
			ip_source: 'string',
			ip_network: 'string',
			ip_interface: 'string',
			ip_url: 'string',
			ip_script: 'string',
			dns_server: 'string',
			use_https: true,
			check_interval: '5',
			check_unit: 'minutes',
			force_interval: '24',
			force_unit: 'hours',
			retry_interval: '60',
			retry_unit: 'seconds',
		},
		call: function(req) {
			const a = req.args;
			const sec = a.section;
			if (!valid_section(sec)) return { ok: false, error: '规则标识仅允许英文字母、数字和下划线' };
			if (!a.lookup_host || match(a.lookup_host, VALID_HOST) == null) {
				return { ok: false, error: '域名格式不合法' };
			}
			const ip_source = match(a.ip_source || 'network', VALID_SOURCE) ? a.ip_source : 'network';
			const check_unit = match(a.check_unit || 'minutes', VALID_UNIT) ? a.check_unit : 'minutes';
			const force_unit = match(a.force_unit || 'hours', VALID_UNIT) ? a.force_unit : 'hours';
			const retry_unit = match(a.retry_unit || 'seconds', VALID_UNIT) ? a.retry_unit : 'seconds';

			const check_val = int(a.check_interval || 5);
			const force_val = int(a.force_interval || 0);
			const retry_val = int(a.retry_interval || 60);
			if (check_val < 1) return { ok: false, error: '检测间隔必须 >= 1' };
			if (force_val < 0) return { ok: false, error: '强制更新周期不能为负数' };
			if (retry_val < 1) return { ok: false, error: '重试间隔必须 >= 1' };

			const u = cursor();
			u.load('ddns');
			const existing = u.get_all('ddns', sec);
			if (a.is_new && existing) {
				u.unload('ddns');
				return { ok: false, error: '已存在同名规则: ' + sec };
			}
			if (!existing) {
				u.set('ddns', sec, 'service');
				u.set('ddns', sec, 'enabled', '1');
			}

			const evt_iface = (a.interface && match(a.interface, VALID_IFACE)) ? a.interface : 'wan';
			const svc_name = trim(a.service_name || '');
			if (svc_name) {
				u.set('ddns', sec, 'service_name', svc_name);
				u.delete('ddns', sec, 'update_url');
				u.delete('ddns', sec, 'update_script');
			} else {
				const u_url = trim(a.update_url || '');
				const u_scr = trim(a.update_script || '');
				if (!u_url && !u_scr) {
					u.unload('ddns');
					return { ok: false, error: '自定义服务商必须填写更新 URL 或更新脚本路径' };
				}
				if (u_url && match(u_url, /^https?:\/\/[^'" \t\r\n;`|&$<>]+$/) == null) {
					u.unload('ddns');
					return { ok: false, error: '自定义更新 URL 格式不合法' };
				}
				if (u_scr && match(u_scr, /^\/[A-Za-z0-9_.\/-]+$/) == null) {
					u.unload('ddns');
					return { ok: false, error: '自定义更新脚本必须为合法绝对路径' };
				}
				u.delete('ddns', sec, 'service_name');
				if (u_url) u.set('ddns', sec, 'update_url', u_url);
				else u.delete('ddns', sec, 'update_url');
				if (u_scr) u.set('ddns', sec, 'update_script', u_scr);
				else u.delete('ddns', sec, 'update_script');
			}
			u.set('ddns', sec, 'use_ipv6', a.use_ipv6 ? '1' : '0');
			u.set('ddns', sec, 'lookup_host', a.lookup_host);
			u.set('ddns', sec, 'domain', a.domain || a.lookup_host);
			u.set('ddns', sec, 'username', a.username || '');
			u.set('ddns', sec, 'password', a.password || '');
			u.set('ddns', sec, 'interface', evt_iface);
			u.set('ddns', sec, 'ip_source', ip_source);
			u.set('ddns', sec, 'use_syslog', '2');

			// Clear old ip_* keys then set the selected source key cleanly
			u.delete('ddns', sec, 'ip_network');
			u.delete('ddns', sec, 'ip_interface');
			u.delete('ddns', sec, 'ip_url');
			u.delete('ddns', sec, 'ip_script');

			if (ip_source == 'network') {
				const net = (a.ip_network && match(a.ip_network, VALID_IFACE)) ? a.ip_network : evt_iface;
				u.set('ddns', sec, 'ip_network', net);
			} else if (ip_source == 'interface') {
				const dev = (a.ip_interface && match(a.ip_interface, VALID_IFACE)) ? a.ip_interface : 'pppoe-wan';
				u.set('ddns', sec, 'ip_interface', dev);
			} else if (ip_source == 'web') {
				if (!a.ip_url || match(a.ip_url, /^https?:\/\/[^'" \t\r\n;`|&$<>]+$/) == null) {
					u.unload('ddns');
					return { ok: false, error: '公网查询 URL 必须以 http:// 或 https:// 开头' };
				}
				u.set('ddns', sec, 'ip_url', a.ip_url);
			} else if (ip_source == 'script') {
				if (!a.ip_script || match(a.ip_script, /^\/[A-Za-z0-9_.\/-]+$/) == null) {
					u.unload('ddns');
					return { ok: false, error: '脚本路径必须为合法绝对路径（如 /usr/bin/myip.sh）' };
				}
				u.set('ddns', sec, 'ip_script', a.ip_script);
			}

			u.set('ddns', sec, 'check_interval', `${check_val}`);
			u.set('ddns', sec, 'check_unit', check_unit);
			u.set('ddns', sec, 'force_interval', `${force_val}`);
			u.set('ddns', sec, 'force_unit', force_unit);
			u.set('ddns', sec, 'retry_interval', `${retry_val}`);
			u.set('ddns', sec, 'retry_unit', retry_unit);

			if (a.dns_server && match(a.dns_server, VALID_DNS) != null) {
				u.set('ddns', sec, 'dns_server', a.dns_server);
			} else {
				u.delete('ddns', sec, 'dns_server');
			}

			if (a.use_https) {
				u.set('ddns', sec, 'use_https', '1');
				if (stat('/etc/ssl/certs')?.type == 'directory') {
					u.set('ddns', sec, 'cacert', '/etc/ssl/certs');
				}
			} else {
				u.set('ddns', sec, 'use_https', '0');
			}

			u.commit('ddns');
			const paths = get_paths(u);
			const pid = get_section_pid(paths.rundir, sec);
			const is_enabled = (u.get('ddns', sec, 'enabled') == '1');
			u.unload('ddns');

			if (pid > 0) {
				system(`kill "${pid}" 2>/dev/null; sleep 1`);
			}
			if (is_enabled) {
				unlink(`${paths.rundir}/${sec}.update`);
				system(`(/usr/lib/ddns/dynamic_dns_updater.sh -v 0 -S "${sec}" -- start >/dev/null 2>&1 &)`);
			}
			return { ok: true, section: sec };
		}
	},

	delete_service: {
		args: { section: 'string' },
		call: function(req) {
			const sec = req.args.section;
			if (!valid_section(sec)) return { ok: false, error: 'Invalid section' };
			const u = cursor();
			u.load('ddns');
			const paths = get_paths(u);
			const pid = get_section_pid(paths.rundir, sec);
			u.delete('ddns', sec);
			u.commit('ddns');
			u.unload('ddns');
			if (pid > 0) {
				system(`kill "${pid}" 2>/dev/null`);
			}
			unlink(`${paths.rundir}/${sec}.pid`);
			unlink(`${paths.rundir}/${sec}.update`);
			return { ok: true, section: sec };
		}
	},

	list_interfaces: {
		call: function() {
			const networks = [];
			const devices = [];
			const seen_dev = {};
			const ub = connect();
			if (ub) {
				const dump = ub.call('network.interface', 'dump');
				if (dump && dump.interface) {
					for (let iface in dump.interface) {
						if (iface.interface == 'loopback') continue;
						const ip4 = length(iface['ipv4-address']) > 0 ? iface['ipv4-address'][0].address : null;
						const ip6 = length(iface['ipv6-address']) > 0 ? iface['ipv6-address'][0].address : null;
						push(networks, {
							name: iface.interface,
							l3_device: iface.l3_device || iface.device || '',
							ipv4: ip4,
							ipv6: ip6,
							up: !!iface.up,
						});
					}
				}
				ub.disconnect();
			}
			const p = popen('ip -o link show 2>/dev/null');
			if (p) {
				const out = p.read('all') || '';
				p.close();
				for (let line in split(out, '\n')) {
					const m = match(line, /^[0-9]+:[ \t]+([A-Za-z0-9_.-]+)[@:]/);
					if (!m) continue;
					const dev = m[1];
					if (dev == 'lo' || seen_dev[dev]) continue;
					seen_dev[dev] = true;
					const ip4 = get_device_ip(dev, false);
					const ip6 = get_device_ip(dev, true);
					const item = { name: dev, ipv4: ip4, ipv6: ip6 };
					if (ip4 || ip6) unshift(devices, item);
					else push(devices, item);
				}
			}
			return { networks, devices };
		}
	},

	test_ip_source: {
		args: {
			ip_source: 'string',
			ip_network: 'string',
			ip_interface: 'string',
			ip_url: 'string',
			ip_script: 'string',
			use_ipv6: false,
		},
		call: function(req) {
			const a = req.args;
			const is_ipv6 = !!a.use_ipv6;
			let ip = null;
			if (a.ip_source == 'network') {
				ip = get_network_ip(a.ip_network || 'wan', is_ipv6);
			} else if (a.ip_source == 'interface') {
				ip = get_device_ip(a.ip_interface || '', is_ipv6);
			} else if (a.ip_source == 'web') {
				ip = get_web_ip(a.ip_url || '', is_ipv6);
			} else if (a.ip_source == 'script') {
				ip = get_script_ip(a.ip_script || '', is_ipv6);
			}
			return { ok: !!ip, ip: ip || null };
		}
	},

	get_log: {
		args: { section: 'string', lines: 120, mask: true },
		call: function(req) {
			const sec = req.args.section;
			if (!valid_section(sec)) return { ok: false, error: 'Invalid section' };
			const max_lines = int(req.args.lines || 120);
			const do_mask = (req.args.mask !== false);
			const u = cursor();
			u.load('ddns');
			const paths = get_paths(u);
			u.unload('ddns');

			const raw = readfile(`${paths.logdir}/${sec}.log`) || '';
			const cleaned = [];
			for (let line in split(raw, '\n')) {
				const t = trim(line);
				if (length(t) == 0) continue;
				push(cleaned, do_mask ? mask_log_line(line) : line);
			}
			const total = length(cleaned);
			const start = total > max_lines ? (total - max_lines) : 0;
			return {
				ok: true,
				section: sec,
				masked: do_mask,
				lines: slice(cleaned, start),
			};
		}
	},

	run_now: {
		args: { section: 'string' },
		call: function(req) {
			const sec = req.args.section;
			if (!valid_section(sec)) return { ok: false, error: 'Invalid section' };

			const u = cursor();
			u.load('ddns');
			const paths = get_paths(u);
			const pid = get_section_pid(paths.rundir, sec);
			u.unload('ddns');

			if (pid > 0) {
				system(`kill "${pid}" 2>/dev/null; sleep 1`);
			}
			unlink(`${paths.rundir}/${sec}.update`);
			system(`(/usr/lib/ddns/dynamic_dns_updater.sh -v 0 -S "${sec}" -- start >/dev/null 2>&1 &)`);
			return { ok: true, section: sec };
		}
	},

	toggle_service: {
		args: { section: 'string', enabled: true },
		call: function(req) {
			const sec = req.args.section;
			if (!valid_section(sec)) return { ok: false, error: 'Invalid section' };
			const en = req.args.enabled ? '1' : '0';

			const u = cursor();
			u.load('ddns');
			const paths = get_paths(u);
			u.set('ddns', sec, 'enabled', en);
			u.commit('ddns');
			const pid = get_section_pid(paths.rundir, sec);
			u.unload('ddns');

			if (pid > 0) {
				system(`kill "${pid}" 2>/dev/null`);
			}
			if (en == '1') {
				unlink(`${paths.rundir}/${sec}.update`);
				system(`(/usr/lib/ddns/dynamic_dns_updater.sh -v 0 -S "${sec}" -- start >/dev/null 2>&1 &)`);
			}
			return { ok: true, section: sec, enabled: en == '1' };
		}
	},

	optimize_config: {
		args: { section: 'string' },
		call: function(req) {
			const sec = req.args.section;
			if (!valid_section(sec)) return { ok: false, error: 'Invalid section' };

			if (stat('/etc/config/ddns.bak.pro') == null) {
				system('cp -a /etc/config/ddns /etc/config/ddns.bak.pro');
			}

			const u = cursor();
			u.load('ddns');
			const paths = get_paths(u);
			const s = u.get_all('ddns', sec);
			if (!s) {
				u.unload('ddns');
				return { ok: false, error: 'Section not found' };
			}

			const changes = [];
			if (s.use_https != '1') {
				u.set('ddns', sec, 'use_https', '1');
				if (stat('/etc/ssl/certs')?.type == 'directory') {
					u.set('ddns', sec, 'cacert', '/etc/ssl/certs');
				}
				push(changes, '开启 HTTPS 加密通信');
			}
			if (!s.dns_server) {
				u.set('ddns', sec, 'dns_server', '223.5.5.5');
				push(changes, '指定 223.5.5.5 防 Fake-IP 干扰');
			}
			const fsec = unit_to_seconds(s.force_interval || 72, s.force_unit || 'hours');
			if (fsec > 0 && fsec < 3600) {
				u.set('ddns', sec, 'force_interval', '24');
				u.set('ddns', sec, 'force_unit', 'hours');
				push(changes, '调整强制更新周期为 24 小时');
			}

			u.commit('ddns');
			const pid = get_section_pid(paths.rundir, sec);
			const enabled = (s.enabled == '1');
			u.unload('ddns');

			if (pid > 0) {
				system(`kill "${pid}" 2>/dev/null; sleep 1`);
			}
			if (enabled) {
				unlink(`${paths.rundir}/${sec}.update`);
				system(`(/usr/lib/ddns/dynamic_dns_updater.sh -v 0 -S "${sec}" -- start >/dev/null 2>&1 &)`);
			}
			return { ok: true, section: sec, changes };
		}
	},

	reload_ddns: {
		call: function() {
			system('(/etc/init.d/ddns restart >/dev/null 2>&1 &)');
			return { ok: true };
		}
	},

	list_providers: {
		call: function() {
			const map = {};
			for (let dir in ['/usr/share/ddns/default', '/usr/share/ddns/custom']) {
				for (let path in (glob(`${dir}/*.json`) || [])) {
					const base = split(path, '/');
					const fn = base[length(base) - 1];
					const name = replace(fn, /\.json$/, '');
					let ipv4 = true;
					let ipv6 = false;
					try {
						const obj = json(readfile(path) || '{}');
						if (obj) {
							ipv4 = !!obj.ipv4;
							ipv6 = !!obj.ipv6;
						}
					} catch (e) {}
					map[name] = { name, ipv4, ipv6 };
				}
			}
			// Fallback for legacy OpenWrt ddns-scripts without JSON service defs
			if (length(keys(map)) == 0) {
				for (let pair in [['/etc/ddns/services', 'ipv4'], ['/etc/ddns/services_ipv6', 'ipv6']]) {
					const txt = readfile(pair[0]) || '';
					for (let line in split(txt, '\n')) {
						const m = match(line, /^"([^"]+)"/);
						if (!m) continue;
						const name = m[1];
						if (!map[name]) map[name] = { name, ipv4: false, ipv6: false };
						map[name][pair[1]] = true;
					}
				}
			}
			const list = sort(keys(map));
			const details = [];
			for (let name in list) {
				push(details, map[name]);
			}
			return { providers: list, details };
		}
	},

	export_rules: {
		args: { include_secrets: true },
		call: function(req) {
			const with_secrets = (req.args.include_secrets !== false);
			const u = cursor();
			u.load('ddns');
			const rules = [];
			u.foreach('ddns', 'service', function(s) {
				push(rules, {
					section: s['.name'],
					enabled: s.enabled == '1',
					service_name: s.service_name || '',
					update_url: s.update_url || '',
					update_script: s.update_script || '',
					use_ipv6: s.use_ipv6 == '1',
					lookup_host: s.lookup_host || '',
					domain: s.domain || '',
					username: s.username || '',
					password: with_secrets ? (s.password || '') : '',
					interface: s.interface || 'wan',
					ip_source: s.ip_source || 'network',
					ip_network: s.ip_network || '',
					ip_interface: s.ip_interface || '',
					ip_url: s.ip_url || '',
					ip_script: s.ip_script || '',
					dns_server: s.dns_server || '',
					use_https: s.use_https == '1',
					cacert: s.cacert || '',
					check_interval: s.check_interval || '5',
					check_unit: s.check_unit || 'minutes',
					force_interval: s.force_interval || '24',
					force_unit: s.force_unit || 'hours',
					retry_interval: s.retry_interval || '60',
					retry_unit: s.retry_unit || 'seconds',
				});
			});
			u.unload('ddns');
			return {
				ok: true,
				format: 'luci-app-ddns-pro-backup',
				version: 1,
				include_secrets: with_secrets,
				exported_at: format_epoch(time()),
				rules,
			};
		}
	},

	import_rules: {
		args: { data: 'string', mode: 'merge' },
		call: function(req) {
			const raw = req.args.data;
			const mode = (req.args.mode == 'replace') ? 'replace' : 'merge';
			if (type(raw) != 'string' || length(trim(raw)) == 0) {
				return { ok: false, error: '导入内容为空' };
			}

			let parsed = null;
			try {
				parsed = json(raw);
			} catch (e) {
				return { ok: false, error: 'JSON 格式解析失败，请检查文件内容' };
			}
			const list = (type(parsed) == 'array') ? parsed : (parsed && type(parsed.rules) == 'array' ? parsed.rules : null);
			if (!list || length(list) == 0) {
				return { ok: false, error: '未在备份中找到有效的 rules 数组' };
			}
			if (length(list) > 100) {
				return { ok: false, error: '单次最多导入 100 条规则' };
			}

			const str = (v) => (type(v) == 'string' ? trim(v) : (v != null ? trim(`${v}`) : ''));
			const validated = [];
			const seen = {};

			for (let i = 0; i < length(list); i++) {
				const r = list[i];
				if (type(r) != 'object') {
					return { ok: false, error: `第 ${i + 1} 条规则不是有效对象` };
				}
				const sec = str(r.section || r.name);
				if (!valid_section(sec)) {
					return { ok: false, error: `第 ${i + 1} 条规则标识不合法（仅允许字母/数字/下划线）` };
				}
				if (seen[sec]) {
					return { ok: false, error: `备份中存在重复的规则标识: ${sec}` };
				}
				seen[sec] = true;

				const lookup_host = str(r.lookup_host);
				if (!lookup_host || match(lookup_host, VALID_HOST) == null) {
					return { ok: false, error: `规则 ${sec} 的域名 (lookup_host) 格式不合法` };
				}

				const service_name = str(r.service_name);
				const update_url = str(r.update_url);
				const update_script = str(r.update_script);
				if (!service_name && !update_url && !update_script) {
					return { ok: false, error: `规则 ${sec} 缺少 service_name 或自定义更新地址/脚本` };
				}
				if (update_url && match(update_url, /^https?:\/\/[^'" \t\r\n;`|&$<>]+$/) == null) {
					return { ok: false, error: `规则 ${sec} 的 update_url 格式不合法` };
				}
				if (update_script && match(update_script, /^\/[A-Za-z0-9_.\/-]+$/) == null) {
					return { ok: false, error: `规则 ${sec} 的 update_script 路径不合法` };
				}

				const ip_source = match(str(r.ip_source) || 'network', VALID_SOURCE) ? (str(r.ip_source) || 'network') : 'network';
				const ip_network = str(r.ip_network);
				const ip_interface = str(r.ip_interface);
				const ip_url = str(r.ip_url);
				const ip_script = str(r.ip_script);
				if (ip_source == 'web' && (!ip_url || match(ip_url, /^https?:\/\/[^'" \t\r\n;`|&$<>]+$/) == null)) {
					return { ok: false, error: `规则 ${sec} 的公网查询 URL (ip_url) 格式不合法` };
				}
				if (ip_source == 'script' && (!ip_script || match(ip_script, /^\/[A-Za-z0-9_.\/-]+$/) == null)) {
					return { ok: false, error: `规则 ${sec} 的脚本路径 (ip_script) 不合法` };
				}

				const evt_iface = (str(r.interface) && match(str(r.interface), VALID_IFACE)) ? str(r.interface) : 'wan';
				const dns_server = str(r.dns_server);
				if (dns_server && match(dns_server, VALID_DNS) == null) {
					return { ok: false, error: `规则 ${sec} 的校验 DNS 格式不合法` };
				}

				const check_val = int(r.check_interval || 5);
				const force_val = int(r.force_interval != null ? r.force_interval : 24);
				const retry_val = int(r.retry_interval || 60);
				if (check_val < 1 || force_val < 0 || retry_val < 1) {
					return { ok: false, error: `规则 ${sec} 的自动更新周期数值不合法` };
				}

				push(validated, {
					section: sec,
					enabled: (r.enabled !== false && r.enabled !== '0' && r.enabled !== 0),
					service_name,
					update_url,
					update_script,
					use_ipv6: (r.use_ipv6 === true || r.use_ipv6 === '1' || r.use_ipv6 === 1),
					lookup_host,
					domain: str(r.domain) || lookup_host,
					username: str(r.username),
					password: (type(r.password) == 'string') ? r.password : '',
					interface: evt_iface,
					ip_source,
					ip_network: (ip_network && match(ip_network, VALID_IFACE)) ? ip_network : evt_iface,
					ip_interface: (ip_interface && match(ip_interface, VALID_IFACE)) ? ip_interface : 'pppoe-wan',
					ip_url,
					ip_script,
					dns_server,
					use_https: (r.use_https === true || r.use_https === '1' || r.use_https === 1),
					cacert: str(r.cacert),
					check_interval: `${check_val}`,
					check_unit: match(str(r.check_unit), VALID_UNIT) ? str(r.check_unit) : 'minutes',
					force_interval: `${force_val}`,
					force_unit: match(str(r.force_unit), VALID_UNIT) ? str(r.force_unit) : 'hours',
					retry_interval: `${retry_val}`,
					retry_unit: match(str(r.retry_unit), VALID_UNIT) ? str(r.retry_unit) : 'seconds',
				});
			}

			system('cp -a /etc/config/ddns /etc/config/ddns.bak.import');

			const u = cursor();
			u.load('ddns');
			const existing_secs = {};
			u.foreach('ddns', 'service', function(s) {
				existing_secs[s['.name']] = s;
			});

			if (mode == 'replace') {
				for (let old_sec in keys(existing_secs)) {
					u.delete('ddns', old_sec);
				}
			}

			for (let r in validated) {
				const sec = r.section;
				const prev = existing_secs[sec];
				if (!prev || mode == 'replace') {
					u.set('ddns', sec, 'service');
				}
				u.set('ddns', sec, 'enabled', r.enabled ? '1' : '0');
				if (r.service_name) {
					u.set('ddns', sec, 'service_name', r.service_name);
					u.delete('ddns', sec, 'update_url');
					u.delete('ddns', sec, 'update_script');
				} else {
					u.delete('ddns', sec, 'service_name');
					if (r.update_url) u.set('ddns', sec, 'update_url', r.update_url);
					else u.delete('ddns', sec, 'update_url');
					if (r.update_script) u.set('ddns', sec, 'update_script', r.update_script);
					else u.delete('ddns', sec, 'update_script');
				}
				u.set('ddns', sec, 'use_ipv6', r.use_ipv6 ? '1' : '0');
				u.set('ddns', sec, 'lookup_host', r.lookup_host);
				u.set('ddns', sec, 'domain', r.domain);
				u.set('ddns', sec, 'username', r.username);
				// In merge mode, keep existing password if backup was exported without secrets
				const final_pass = (r.password != '' || mode == 'replace' || !prev) ? r.password : (prev.password || '');
				u.set('ddns', sec, 'password', final_pass);
				u.set('ddns', sec, 'interface', r.interface);
				u.set('ddns', sec, 'ip_source', r.ip_source);
				u.set('ddns', sec, 'use_syslog', '2');

				u.delete('ddns', sec, 'ip_network');
				u.delete('ddns', sec, 'ip_interface');
				u.delete('ddns', sec, 'ip_url');
				u.delete('ddns', sec, 'ip_script');
				if (r.ip_source == 'network') u.set('ddns', sec, 'ip_network', r.ip_network);
				else if (r.ip_source == 'interface') u.set('ddns', sec, 'ip_interface', r.ip_interface);
				else if (r.ip_source == 'web') u.set('ddns', sec, 'ip_url', r.ip_url);
				else if (r.ip_source == 'script') u.set('ddns', sec, 'ip_script', r.ip_script);

				u.set('ddns', sec, 'check_interval', r.check_interval);
				u.set('ddns', sec, 'check_unit', r.check_unit);
				u.set('ddns', sec, 'force_interval', r.force_interval);
				u.set('ddns', sec, 'force_unit', r.force_unit);
				u.set('ddns', sec, 'retry_interval', r.retry_interval);
				u.set('ddns', sec, 'retry_unit', r.retry_unit);

				if (r.dns_server) u.set('ddns', sec, 'dns_server', r.dns_server);
				else u.delete('ddns', sec, 'dns_server');

				if (r.use_https) {
					u.set('ddns', sec, 'use_https', '1');
					if (r.cacert && match(r.cacert, /^\/[A-Za-z0-9_.\/-]+$/)) {
						u.set('ddns', sec, 'cacert', r.cacert);
					} else if (stat('/etc/ssl/certs')?.type == 'directory') {
						u.set('ddns', sec, 'cacert', '/etc/ssl/certs');
					}
				} else {
					u.set('ddns', sec, 'use_https', '0');
				}
			}

			u.commit('ddns');
			u.unload('ddns');

			system('(/etc/init.d/ddns restart >/dev/null 2>&1 &)');
			return {
				ok: true,
				mode,
				imported: length(validated),
				backup: '/etc/config/ddns.bak.import',
			};
		}
	}
};

return { 'luci.ddns_pro': methods };
