# luci-app-ddns-pro

> 面向 OpenWrt / QWRT 的现代化、深度优化版动态 DNS（DDNS）LuCI 管理面板。  
> A modern, optimized LuCI JS + ucode dashboard for OpenWrt / QWRT `ddns-scripts`.

`luci-app-ddns-pro` 基于标准 OpenWrt `ddns-scripts` 与 `/etc/config/ddns` 重新设计前端与交互体验，针对国内家庭宽带与旁路由/分流（如 OpenClash Fake-IP）场景做了多项实用优化，**零侵入、可直接与原生 `luci-app-ddns` 共存**。

---
“吐槽下原版:获取服务商的脚本路径经常错误，重新做了个优化过美化自己用的”
## 核心特性与优化

- **现代化卡片看板 & 深浅主题自适应**  
  顶部 KPI 卡片实时展示 WAN 公网 IP（一键复制）、运行/启用规则数、公网真实解析同步状态与配置体检结果；完整适配浅色与深色模式（兼容 `luci-theme-design` 等主题，原生下拉菜单无白底遮字问题）。
- **一键安全与防 Fake-IP 污染优化**  
  自动体检规则隐患（明文 HTTP 调用 API、未指定校验 DNS 易受 OpenClash Fake-IP 干扰、强制更新周期过短等），支持一键自动备份原配置（`/etc/config/ddns.bak.pro`）并开启 HTTPS 加密 + 指定 `223.5.5.5` 公共 DNS 校验 + 合理化强更周期。
- **独立的「本机 IP 来源」配置与实时测试**  
  规则卡片直接提供入口，支持 4 种获取方式：
  - `network`（路由器网络接口，如 `wan` / `wan6`）
  - `interface`（物理/虚拟网卡，如 `pppoe-wan`，支持 PPPoE 点对点地址提取与带 IP 网卡置顶）
  - `web`（公网 URL 查询，内置国内直连预设）
  - `script`（自定义脚本）  
  内置 **「测试获取本机 IP」** 按钮，配置时即可实时验证所选来源能否正确拿到公网 IP。
- **独立的「自动更新时间」快捷入口**  
  直观修改 **自动检测间隔**（`check_interval`）、**强制更新周期**（`force_interval`，支持设为 `0` 仅 IP 变动时更新）与 **出错重试间隔**（`retry_interval`），无需在多层级原生表单里翻找。
- **完整自动识别全部已安装服务商 + 自定义模式**  
  自动读取路由器 `/usr/share/ddns/default/*.json` 与 `/usr/share/ddns/custom/*.json`（旧版 OpenWrt 自动兼容 `/etc/ddns/services*`），标注每个服务商的 `v4/v6` 支持能力；新安装任意 `ddns-scripts-*` 服务商插件（如 Cloudflare、DNSPod、阿里云等）即自动出现，同时支持 **自定义更新 URL / 脚本**。
- **双模式日志查看（脱敏日志 / 完整日志）**  
  规则卡片同时提供 **「脱敏日志」** 与 **「完整日志」** 两个独立入口，弹窗内支持一键切换与复制：脱敏模式自动对 `AccessKeyId`、`Signature`、`SignatureNonce`、`password`、`token`、`secret` 打码便于安全截图；完整模式展示原始日志并附带防泄露提醒，方便深度排错。
- **规则一键导出 / 导入备份**  
  顶部工具栏提供 **「导出规则」**（支持含完整密钥或脱敏模板导出为 JSON）与 **「导入规则」**（支持文件上传或直接粘贴 JSON、支持「合并导入 / 完全覆盖」两种模式，合并导入空密码不覆盖旧密钥，导入前自动全量校验并备份原配置至 `/etc/config/ddns.bak.import`）。
- **极简轻量，无架构限制**  
  纯 LuCI JS View + `rpcd-mod-ucode` 后端，安装包仅约 **16 KB**，`Architecture: all`（通用于 x86_64 / aarch64 / arm / mips）。

---

## 环境要求

- OpenWrt 23.05+ / QWRT 24.x–25.x（需支持 LuCI JS View 与 `rpcd-mod-ucode`）
- 已安装核心依赖：`luci-base`、`rpcd-mod-ucode`、`ddns-scripts`
- 按需安装对应服务商插件（例如阿里云 `ddns-scripts-aliyun`、Cloudflare `ddns-scripts-cloudflare`、腾讯云 `ddns-scripts-dnspod` 等）

---

## 快速安装

1. 前往 [Releases](https://github.com/AGame43/luci-app-ddns-pro/releases) 下载最新的 `luci-app-ddns-pro_*_all.ipk`。
2. 上传到路由器 `/tmp` 目录并安装：

```sh
opkg install /tmp/luci-app-ddns-pro_1.3.0-r1_all.ipk
```

3. **重新登录 LuCI**（或在浏览器按 `Ctrl + F5` 强刷缓存），进入 **服务 → 动态 DNS Pro** 即可使用。

> 安装过程仅清理 LuCI 缓存并重启 `rpcd`，**不会修改或覆盖** 你现有的 `/etc/config/ddns` 规则。

---

## 从源码打包

本项目自带零依赖 Python 打包脚本（Python 3.8+ 即可，无需 OpenWrt SDK）：

```sh
python3 build_ipk.py
```

构建完成后会在 `dist/` 目录生成 `luci-app-ddns-pro_<version>_all.ipk`。

---

## 项目结构

```text
luci-app-ddns-pro/
├── build_ipk.py                                            # 零依赖 .ipk 构建脚本
└── root/
    ├── usr/share/luci/menu.d/luci-app-ddns-pro.json        # LuCI 菜单注册 (服务 -> 动态 DNS Pro)
    ├── usr/share/rpcd/acl.d/luci-app-ddns-pro.json         # rpcd ubus / uci 权限配置
    ├── usr/share/rpcd/ucode/ddns_pro.uc                    # ucode 后端 RPC（状态/配置/测速/优化/脱敏日志）
    └── www/luci-static/resources/view/ddns_pro/index.js    # LuCI 现代化前端看板与弹窗表单
```

---

## 卸载

```sh
opkg remove luci-app-ddns-pro
```

卸载同样不会删除你的 `/etc/config/ddns` 配置。

---

## License

[MIT](./LICENSE)
