#!/bin/sh
LAYERS=$(ls qgis-cesium-qmltest_*.png | sed -n 's/^qgis-cesium-\(qmltest_.*\)\.png$/\1/p' | grep -v '^$' | sort -u | paste -sd, -)
export SKIPQGIS=1 NOBASE=1 CANVAS_PORT=8520
for eng in maplibre navara; do
  echo "=== $eng $(date +%T) ===" >> _full_status.txt
  node compare.mjs "$eng" "139.70,35.68,139.99,35.73" _qml_verify qmltest_RandomMarkerFill "$LAYERS" > "_full_${eng}.log" 2>&1
  echo "$eng:$?" >> _full_status.txt
done
echo DONEALL2 >> _full_status.txt
