"""Read complete Android package dumps without early-exit grep pipelines."""
import json
import re
import sys
from pathlib import Path

def capture(dump, uid_output, package):
    # Android package dumps may call this appId or userId; get the actual
    # installed UID from Package Manager's explicit --user 0 listing.
    uid = re.search(r"(?m)^package:" + re.escape(package) + r"\s+uid:(\d+)\s*$", uid_output)
    version = re.search(r"\bversionCode=(\d+)\b", dump)
    first = re.search(r"(?m)^\s*firstInstallTime=(.+?)\s*$", dump)
    if not (uid and version and first):
        raise ValueError(f"Missing identity fields: uid={bool(uid)}, version={bool(version)}, firstInstallTime={bool(first)}; see captured package dump")
    return {"package": package, "uid": int(uid.group(1)), "versionCode": int(version.group(1)), "firstInstallTime": first.group(1).strip()}

def compare(before, after, minimum):
    for key in ("package", "uid", "firstInstallTime"):
        if before[key] != after[key]:
            raise ValueError(f"Installation identity changed: {key}: {before[key]!r} -> {after[key]!r}")
    if after["versionCode"] <= before["versionCode"] or after["versionCode"] < minimum:
        raise ValueError(f"Version code did not advance to the required minimum: {before['versionCode']} -> {after['versionCode']}")
    print("PASS: installation identity preserved; versionCode advanced", before["versionCode"], "->", after["versionCode"])

if __name__ == "__main__":
    command, *args = sys.argv[1:]
    if command == "capture":
        dump, uid, pkg = args
        print(json.dumps(capture(Path(dump).read_text(), Path(uid).read_text(), pkg)))
    elif command == "compare":
        old, new, minimum = args
        compare(json.loads(Path(old).read_text()), json.loads(Path(new).read_text()), int(minimum))
    else:
        raise ValueError("Unknown command")
