#!/bin/sh
# Renders one language and makes the files to hand out: sh film/deliver.sh <en|ko>
# Needs CHROME, the phone pictures in out/body and the sound in out/<language>.wav.
set -e
l=$1; m=out/master-$l.mov; name=openstreamdeck-film-$l
tags="-color_primaries bt709 -color_trc bt709 -colorspace bt709 -movflags +faststart"
mkdir -p out/film
node film/render.mjs $l out/body $m 2 video
ffmpeg -v error -y -i $m -i out/$l.wav -c:v libx264 -preset medium -crf 15 -pix_fmt yuv420p $tags -c:a aac -b:a 320k out/film/$name-4k.mp4 &
ffmpeg -v error -y -i $m -i out/$l.wav -vf scale=1920:-2:flags=lanczos -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p $tags -c:a aac -b:a 256k out/film/$name-1080p.mp4 &
wait
