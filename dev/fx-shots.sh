#!/bin/sh
# Forward and look-back frames of the whole game at pinned gaps: sh dev/fx-shots.sh before|after
cd "$(dirname "$0")/.." || exit 1
for zone in slope cave gorge; do
  for dir in fwd back; do
    for gap in 60 30 10; do
      keys="KeyW:0-9"; [ $dir = back ] && keys="KeyW:0-9,KeyC:1-9"
      node tools/shot.mjs "/dev/fxgame.html?auto=1&bot=1&zone=$zone&gap=$gap" --out "shots/fx/$1-$zone-$dir-$gap" --at 3.5 --keys "$keys" >/dev/null
    done
  done
  ffmpeg -loglevel error -y $(for dir in fwd back; do for gap in 60 30 10; do printf -- '-i shots/fx/%s-%s-%s-%s-00.jpg ' "$1" $zone $dir $gap; done; done) \
    -filter_complex "[0][1][2][3][4][5]xstack=inputs=6:layout=0_0|w0_0|w0+w1_0|0_h0|w0_h0|w0+w1_h0,scale=1920:-2" "shots/fx/$1-$zone.jpg"
done
