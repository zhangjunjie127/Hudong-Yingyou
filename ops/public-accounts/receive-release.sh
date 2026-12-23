#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
base=/opt/hudong-public
cd "$base"
exec 9>.workbench-release.lock
flock -n 9
mountpoint -q /var/lib/hudongpublic
systemctl is-active --quiet hudong-public
old=$(readlink -e current)
[[ -L current && "$old" == "$base/releases/"* ]]
free=$(df -B1 --output=avail releases | tail -1)
(( free >= 6*1024*1024*1024 )) || { echo "Need 6 GiB free on release volume"; exit 1; }
stage=$(mktemp -d "$base/releases/.incoming.XXXXXXXX")
cleanup() {
  if [[ -n "$stage" && "$stage" == "$base/releases/.incoming."* ]]; then
    rm -rf --one-file-system -- "$stage"
  fi
}
trap cleanup EXIT
# Unpack as an unprivileged account. Never execute uploaded code as root.
chown hudong-deploy "$stage"
runuser -u hudong-deploy -- python3 -c '
import sys,tarfile
size = 0
with tarfile.open(fileobj=sys.stdin.buffer,mode="r|gz") as archive:
    for member in archive:
        size += member.size
        if size > 4*1024**3:
            raise ValueError("Release exceeds 4 GiB")
        archive.extract(member,sys.argv[1],filter="data")
' "$stage"
chown -hR root:root "$stage"
chmod -R a+rX,go-w "$stage"
sha=$(cat "$stage/REVISION")
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
for file in dist/daemon/local-tenant-server.js dist/daemon/local-tenant-worker.js dist/tenant-renderer/index.html package.json; do
  test -s "$stage/$file"
done
test -d "$stage/node_modules"
test -d "$stage/.runtime/preinstalled-plugins"
dest="$base/releases/$sha"
[[ "$old" != "$dest" ]] || exit 0
test ! -e "$dest"
mv -T "$stage" "$dest"
stage=
switch() {
  ln -s "$1" "$base/.next-$$"
  mv -Tf "$base/.next-$$" current
}
healthy() {
  systemctl is-active --quiet hudong-public &&
    curl -fsS --max-time 4 --resolve hudong.putongputong.cfd:443:127.0.0.1 https://hudong.putongputong.cfd/ -o /dev/null &&
    curl -fsS --max-time 4 --resolve hudong.putongputong.cfd:443:127.0.0.1 https://hudong.putongputong.cfd/api/local-auth/session |
      python3 -c 'import sys,json; x=json.load(sys.stdin); sys.exit(not (x.get("accountMode")=="manual" and x["user"] is None))'
}
healthy
switch "$dest"
if systemctl restart hudong-public; then
  for _ in {1..15}; do
    sleep 2
    if healthy; then echo "Live: $sha"; exit 0; fi
  done
fi
switch "$old"
systemctl restart hudong-public
echo "Release failed; reverted to $old" >&2
exit 1
