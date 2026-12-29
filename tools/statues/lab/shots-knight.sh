#!/bin/sh
# снимки коня в игре для приёмки: .work/accept/
cd "$(dirname "$0")/.."
Q='map:{b8:\"bn\",c8:\"bq\",a8:\"br\",b1:\"wn\",c1:\"wq\",a1:\"wr\"}'
B='at:[-2.5,.9,-3.5]'; W='at:[-2.5,.9,3.5]'
echo '[{"w":393,"h":852,"d":3,"out":"accept/game-phone.png","js":"shot({})"},
{"w":800,"h":1200,"d":1,"out":"accept/close.png","js":"shot({'$Q','$B',dist:6.6,az:8,el:8,fov:18})"},
{"w":800,"h":1200,"d":1,"out":"accept/side.png","js":"shot({'$Q','$B',dist:6.6,az:-75,el:8,fov:18})"},
{"w":800,"h":1200,"d":1,"out":"accept/close-light.png","js":"shot({'$Q','$W',dist:6.6,az:188,el:8,fov:18})"},
{"w":800,"h":1200,"d":1,"out":"t/back-w.png","js":"shot({'$Q','$W',dist:6.6,az:8,el:12,fov:18})"},
{"w":800,"h":1200,"d":1,"out":"t/back-b.png","js":"shot({'$Q','$B',dist:6.6,az:188,el:12,fov:18})"},
{"w":1400,"h":700,"d":1,"out":"accept/lineup.png","js":"shot({at:[0,.8,-3.5],dist:13,az:0,el:9,fov:24})"},
{"w":800,"h":800,"d":1,"out":"t/top-w.png","js":"shot({'$Q','$W',dist:5,az:0,el:55,fov:22})"}]' | PORT=8242 node .work/lab/lab.js 2>&1 | grep -v "ms$"
python - <<'P'
from PIL import Image
a, b = Image.open('.work/t/back-w.png'), Image.open('.work/t/back-b.png')
im = Image.new('RGB', (a.width + b.width, a.height)); im.paste(a, (0, 0)); im.paste(b, (a.width, 0)); im.save('.work/accept/back.png')
P
