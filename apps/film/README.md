# The OpenStreamDeck film

A 45-second film in English and Korean. The keys of the deck drive it: Play starts it, Undo plays it backwards, Mute silences it.

- `film/timeline.mjs` is the clock. Every scene, press and camera move is there in beats (112 a minute, 84 in all), and the picture and the sound both read it.
- `film/film.mjs` and `film/index.html` draw any frame in a browser.
- `film/phone.py` renders the phone's body in Blender.
- `editor/` makes a key in the real editor, with made-up settings, and takes a picture after every step. The film shows those.
- `film/sound.py` makes the music and the sounds with numpy.
- `storyboard/` holds the plan, and `look/` the still pictures it was made from.

## Make it

You need Node.js, pnpm, uv, ffmpeg, Blender 5.3 and a Chromium. Run these in `apps/film`, with `CHROME` set to the path of the Chromium program. The phone takes about an hour on a Mac with Apple silicon. If you stop it, the same command goes on from there.

```sh
pnpm install
mkdir -p out && node film/jobs.mjs out/all.json
blender -b -P film/phone.py -- out/all.json out/body 2560 0 1
(cd ../desktop/editor && pnpm install && pnpm exec vite build --outDir ../../film/out/editor --emptyOutDir)
for l in en ko; do
  node editor/shoot.mjs $l out/editor out/make-$l
  node film/render.mjs $l out/body out/shot 1 frames 478 && cp out/shot/$l-0478.jpg out/shot-$l.jpg
  uv run --with numpy --with scipy --with pyloudnorm python film/sound.py $l out/$l.wav
  sh film/deliver.sh $l
done
```

The finished files are in `out/film`. Git ignores `out`.
