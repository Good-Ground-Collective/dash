#!/bin/bash
# Temporary: prints memory, swap, pressure and the memory of each kind of process every 10 seconds.
while :; do
  awk -v t="$(date +%T)" '/^MemTotal|^MemAvailable|^SwapTotal|^SwapFree/{m[$1]=int($2/1024)} END{printf "MEM %s total=%d avail=%d swapused=%d ", t, m["MemTotal:"], m["MemAvailable:"], m["SwapTotal:"]-m["SwapFree:"]}' /proc/meminfo
  printf 'psi=%s load=%s ' "$(sed -n 's/^full avg10=\([0-9.]*\).*/\1/p' /proc/pressure/memory)" "$(cut -d' ' -f1 /proc/loadavg)"
  sudo python3 -I - <<'P'
import os, collections
n, m = collections.Counter(), collections.Counter()
for p in filter(str.isdigit, os.listdir('/proc')):
    try:
        c = open(f'/proc/{p}/cmdline').read().replace('\0', ' ')
        pss = next(int(l.split()[1]) for l in open(f'/proc/{p}/smaps_rollup') if l.startswith('Pss:'))
    except (OSError, StopIteration):
        continue
    if 'serve-mission-control-stub' in c: k = 'stub'
    elif c.startswith('node build'): k = 'web'
    elif 'chrome' in c or 'headless_shell' in c: k = 'chromium'
    elif 'playwright' in c: k = 'playwright'
    elif c.startswith('/bin/sh -c'): k = 'sh'
    else: k = 'other'
    n[k] += 1; m[k] += pss // 1024
print(' '.join(f'{k}={n[k]}:{m[k]}MB' for k in sorted(m)))
P
  sleep 10
done
