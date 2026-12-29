#!/bin/sh
# снимки королевы в игре для приёмки: .work/accept/
cd "$(dirname "$0")/.."
Q='map:{d8:\"bq\",e8:\"bk\",c8:\"bb\",d1:\"wq\",e1:\"wk\",c1:\"wb\"}'
echo '[{"w":393,"h":852,"d":3,"out":"accept/game-phone.png","js":"shot({})"},
{"w":800,"h":1200,"d":1,"out":"accept/close.png","js":"shot({'$Q',at:[-.5,.9,-3.5],dist:6.6,az:8,el:8,fov:18})"},
{"w":800,"h":1200,"d":1,"out":"accept/close-light.png","js":"shot({'$Q',at:[-.5,.9,3.5],dist:6.6,az:188,el:8,fov:18})"},
{"w":800,"h":1200,"d":1,"out":"t/back-w.png","js":"shot({'$Q',at:[-.5,.9,3.5],dist:6.6,az:8,el:10,fov:18})"},
{"w":800,"h":1200,"d":1,"out":"t/back-b.png","js":"shot({'$Q',at:[-.5,.9,-3.5],dist:6.6,az:188,el:10,fov:18})"},
{"w":1400,"h":700,"d":1,"out":"accept/lineup.png","js":"shot({at:[0,.8,-3.5],dist:13,az:0,el:9,fov:24})"},
{"w":800,"h":1000,"d":1,"out":"t/face-b.png","js":"shot({'$Q',at:[-.5,1.5,-3.5],dist:2.6,az:10,el:5,fov:16})"},
{"w":800,"h":1000,"d":1,"out":"t/face-w.png","js":"shot({'$Q',at:[-.5,1.5,3.5],dist:2.6,az:190,el:5,fov:16})"},
{"w":800,"h":1000,"d":1,"out":"t/hands-w.png","js":"shot({'$Q',at:[-.5,1.05,3.5],dist:2.6,az:186,el:12,fov:16})"},
{"w":800,"h":800,"d":1,"out":"accept/game-top.png","js":"shot({'$Q',at:[-.5,.9,3.5],dist:5,az:0,el:62,fov:22})"}]' | node .work/lab/lab.js 2>&1 | grep -v "ms$"
python - <<'P'
from PIL import Image
a, b = Image.open('.work/t/back-w.png'), Image.open('.work/t/back-b.png')
im = Image.new('RGB', (a.width + b.width, a.height)); im.paste(a, (0, 0)); im.paste(b, (a.width, 0)); im.save('.work/accept/back.png')
P
