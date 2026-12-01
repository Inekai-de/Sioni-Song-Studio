"""Read a backup actually written by the unmodified 0.1.8 application."""
import argparse
import hashlib
import importlib.util
import json
import sys
import tempfile
import threading
from pathlib import Path
from http.server import ThreadingHTTPServer
from playwright.sync_api import expect, sync_playwright

parser=argparse.ArgumentParser()
parser.add_argument("old",type=Path);parser.add_argument("new",type=Path)
parser.add_argument("--chrome",required=True);parser.add_argument("--runner",required=True)
args=parser.parse_args()
sys.argv=[sys.argv[0],str(args.old),"--chrome",args.chrome,"--runner",args.runner]
spec=importlib.util.spec_from_file_location("archive_test",Path(__file__).with_name("roundtrip.py"))
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
    root=Path(tmp);source=mod.Device(root/"source",True);target=mod.Device(root/"target",False)
    server=ThreadingHTTPServer(("127.0.0.1",0),mod.Host)
    server.device=source;server.archive=root/"legacy.sionibackup"
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    try:
        ctx,page=mod.session(pw,server,root/"p1")
        page.get_by_role("button",name="Sicherung",exact=True).click()
        panel=page.locator(".studio-backup")
        mod.b(panel,"Gesamte Bibliothek sichern").click()
        expect(panel.get_by_role("status")).to_contain_text("Sicherung gespeichert.",timeout=60000)
        assert page.evaluate("testSave()");ctx.close()
        raw=server.archive.read_bytes()
        assert json.loads(raw[48:48+int.from_bytes(raw[8:16],"little")])["version"]==1
        mod.args.ui=args.new.resolve();server.device=target
        ctx,page=mod.session(pw,server,root/"p2");mod.restore_ui(page);ctx.close()
        assert target.imports==1 and target.invoke("list_folders",{})["all"]==506
        for src in source.songs.glob("*.wav"):
            assert hashlib.sha256(src.read_bytes()).digest()==hashlib.sha256((target.songs/src.name).read_bytes()).digest()
        assert not mod.errors,mod.errors
    finally:
        server.shutdown();server.server_close();source.close();target.close()
print("Original 0.1.8 archive restored by 0.1.11 with 506 songs and matching audio hashes")
