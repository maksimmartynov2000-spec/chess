# все файлы сайта с живого адреса сверяем с репозиторием
cd /home/user/chess; U=https://maksimmartynov2000-spec.github.io/chess
git ls-files | grep -vE '^(tools/|\.|CLAUDE|README)' | xargs -P 8 -I{} sh -c 'a=$(curl -s "'$U'/{}?t='$RANDOM'" | sha1sum | cut -c1-12); b=$(git show HEAD:"{}" | sha1sum | cut -c1-12); [ "$a" = "$b" ] && echo ok || echo "НЕ СОВПАЛ {}"' | sort | uniq -c
