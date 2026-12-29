#!/bin/sh
# снимки пешки в игре: .work/accept/ и .work/t/
cd "$(dirname "$0")/.."
Q='map:{c7:\"bp\",d7:\"bp\",e7:\"bp\",d8:\"bq\",e8:\"bk\",c8:\"bb\",c2:\"wp\",d2:\"wp\",e2:\"wp\",d1:\"wq\",e1:\"wk\",c1:\"wb\"}'
P='map:{d7:\"bp\",e7:\"bp\",d2:\"wp\",e2:\"wp\"}'
echo '[{"w":393,"h":852,"d":3,"out":"accept/game-phone.png","js":"shot({})"},
{"w":900,"h":900,"d":1,"out":"accept/close.png","js":"shot({'$P',at:[0,.62,-2.5],dist:5.2,az:8,el:8,fov:16})"},
{"w":900,"h":900,"d":1,"out":"accept/close-light.png","js":"shot({'$P',at:[0,.62,2.5],dist:5.2,az:188,el:8,fov:16})"},
{"w":900,"h":900,"d":1,"out":"t/back-w.png","js":"shot({'$P',at:[0,.62,2.5],dist:5.2,az:8,el:14,fov:16})"},
{"w":900,"h":900,"d":1,"out":"t/back-b.png","js":"shot({'$P',at:[0,.62,-2.5],dist:5.2,az:188,el:14,fov:16})"},
{"w":1400,"h":700,"d":1,"out":"accept/lineup.png","js":"shot({at:[0,.8,-3.5],dist:13,az:0,el:9,fov:24})"},
{"w":1400,"h":700,"d":1,"out":"t/lineup-w.png","js":"shot({at:[0,.8,3.5],dist:13,az:180,el:9,fov:24})"},
{"w":800,"h":800,"d":1,"out":"t/face-b.png","js":"shot({'$P',at:[.5,.93,-2.5],dist:2.4,az:10,el:4,fov:14})"},
{"w":800,"h":800,"d":1,"out":"t/face-w.png","js":"shot({'$P',at:[.5,.93,2.5],dist:2.4,az:190,el:4,fov:14})"},
{"w":800,"h":800,"d":1,"out":"t/top-w.png","js":"shot({'$Q',at:[0,.6,2.5],dist:6,az:0,el:48,fov:22})"},
{"w":800,"h":800,"d":1,"out":"t/top-b.png","js":"shot({'$Q',at:[0,.6,-2.5],dist:6,az:0,el:48,fov:22})"}]' | PORT=8241 node .work/lab/lab.js 2>&1 | grep -v "ms$"
python - <<'P'
from PIL import Image
a, b = Image.open('.work/t/back-w.png'), Image.open('.work/t/back-b.png')
im = Image.new('RGB', (a.width + b.width, a.height)); im.paste(a, (0, 0)); im.paste(b, (a.width, 0)); im.save('.work/accept/back.png')
g = Image.open('.work/accept/game-phone.png'); w, h = g.size
g.crop((0, int(h * .50), w, int(h * .86))).save('.work/t/phone-crop.png')
P
