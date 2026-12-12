import io
import json
import os
import tarfile
import time

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.join(BASE_DIR, "root")
DIST_DIR = os.path.join(BASE_DIR, "dist")

PKG_NAME = "luci-app-ddns-pro"
PKG_VER = "1.3.0-r1"
PKG_ARCH = "all"
IPK_NAME = f"{PKG_NAME}_{PKG_VER}_{PKG_ARCH}.ipk"

CONTROL_TEXT = f"""Package: {PKG_NAME}
Version: {PKG_VER}
Depends: libc, luci-base, rpcd-mod-ucode, ddns-scripts
Section: luci
Architecture: {PKG_ARCH}
Installed-Size: 24576
Description: Modern, optimized LuCI JS dashboard for OpenWrt/QWRT Dynamic DNS
"""

POSTINST_TEXT = """#!/bin/sh
[ -n "${IPKG_INSTROOT}" ] && exit 0
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache* 2>/dev/null || true
/etc/init.d/rpcd restart 2>/dev/null || true
exit 0
"""

POSTRM_TEXT = """#!/bin/sh
[ -n "${IPKG_INSTROOT}" ] && exit 0
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache* 2>/dev/null || true
/etc/init.d/rpcd restart 2>/dev/null || true
exit 0
"""


def reset_tarinfo(ti: tarfile.TarInfo, mode: int, mtime: int) -> tarfile.TarInfo:
    ti.uid = 0
    ti.gid = 0
    ti.uname = "root"
    ti.gname = "root"
    ti.mode = mode
    ti.mtime = mtime
    return ti


def add_bytes(tf: tarfile.TarFile, name: str, data: bytes, mode: int, mtime: int):
    ti = tarfile.TarInfo(name=name)
    reset_tarinfo(ti, mode, mtime)
    ti.size = len(data)
    tf.addfile(ti, io.BytesIO(data))


def add_dir(tf: tarfile.TarFile, name: str, mtime: int):
    ti = tarfile.TarInfo(name=name)
    ti.type = tarfile.DIRTYPE
    reset_tarinfo(ti, 0o755, mtime)
    ti.size = 0
    tf.addfile(ti)


def build():
    for rel in [
        "usr/share/luci/menu.d/luci-app-ddns-pro.json",
        "usr/share/rpcd/acl.d/luci-app-ddns-pro.json",
    ]:
        with open(os.path.join(ROOT_DIR, rel), "r", encoding="utf-8") as f:
            json.load(f)

    mtime = int(time.time())
    os.makedirs(DIST_DIR, exist_ok=True)

    ctrl_buf = io.BytesIO()
    with tarfile.open(fileobj=ctrl_buf, mode="w:gz", format=tarfile.USTAR_FORMAT) as ctf:
        add_dir(ctf, ".", mtime)
        add_bytes(ctf, "./control", CONTROL_TEXT.replace("\r\n", "\n").encode("utf-8"), 0o644, mtime)
        add_bytes(ctf, "./postinst", POSTINST_TEXT.replace("\r\n", "\n").encode("utf-8"), 0o755, mtime)
        add_bytes(ctf, "./postrm", POSTRM_TEXT.replace("\r\n", "\n").encode("utf-8"), 0o755, mtime)
    control_tar_gz = ctrl_buf.getvalue()

    data_buf = io.BytesIO()
    with tarfile.open(fileobj=data_buf, mode="w:gz", format=tarfile.USTAR_FORMAT) as dtf:
        add_dir(dtf, ".", mtime)
        for dirpath, dirnames, filenames in os.walk(ROOT_DIR):
            dirnames.sort()
            filenames.sort()
            rel_dir = os.path.relpath(dirpath, ROOT_DIR).replace("\\", "/")
            if rel_dir != ".":
                add_dir(dtf, "./" + rel_dir, mtime)
            for fn in filenames:
                full_path = os.path.join(dirpath, fn)
                rel_file = ("./" + fn) if rel_dir == "." else f"./{rel_dir}/{fn}"
                mode = 0o755 if fn.endswith(".uc") else 0o644
                with open(full_path, "rb") as f:
                    raw = f.read().replace(b"\r\n", b"\n")
                add_bytes(dtf, rel_file, raw, mode, mtime)
    data_tar_gz = data_buf.getvalue()

    ipk_path = os.path.join(DIST_DIR, IPK_NAME)
    with tarfile.open(ipk_path, mode="w:gz", format=tarfile.USTAR_FORMAT) as itf:
        add_bytes(itf, "./debian-binary", b"2.0\n", 0o644, mtime)
        add_bytes(itf, "./control.tar.gz", control_tar_gz, 0o644, mtime)
        add_bytes(itf, "./data.tar.gz", data_tar_gz, 0o644, mtime)

    with tarfile.open(ipk_path, mode="r:gz") as itf:
        names = itf.getnames()
        assert "./debian-binary" in names and "./control.tar.gz" in names and "./data.tar.gz" in names, names
        with tarfile.open(fileobj=itf.extractfile("./data.tar.gz"), mode="r:gz") as dtf:
            dnames = dtf.getnames()
            assert "./usr/share/rpcd/ucode/ddns_pro.uc" in dnames, dnames
            assert "./www/luci-static/resources/view/ddns_pro/index.js" in dnames, dnames

    print(f"BUILT_OK: {ipk_path} ({os.path.getsize(ipk_path)} bytes)")


if __name__ == "__main__":
    build()
