#!/bin/sh
# heavy.sh команда... — тяжёлая сборка: одновременно не больше двух на всех, по два потока на каждую
D=/tmp/claude-0/s/859676468617/scratchpad
export OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2 MKL_NUM_THREADS=2 NUMEXPR_NUM_THREADS=2
while :; do
  for i in 1 2; do
    exec 9>"$D/heavy.$i"
    if flock -n 9; then exec nice -n 5 "$@"; fi
    exec 9>&-
  done
  sleep 2
done
