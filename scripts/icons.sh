#!/bin/sh
# Erzeugt alle App-Symbole aus public/icon.svg (braucht rsvg-convert)
set -e
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
sed 's/ rx="112"//' public/icon.svg > "$T/square.svg"
# Inhalt in die sichere Zone verkleinern: einmal mit, einmal ohne Hintergrund
sed 's/<g fill="none"/<g transform="translate(97 97) scale(.62)" fill="none"/' "$T/square.svg" > "$T/mask.svg"
sed 's/<rect[^>]*>//; s/translate(97 97) scale(.62)/translate(138 138) scale(.46)/' "$T/mask.svg" > "$T/fg.svg"
for s in 192 512; do rsvg-convert -w $s -h $s public/icon.svg -o public/icon-$s.png; done
rsvg-convert -w 180 -h 180 "$T/square.svg" -o public/icon-180.png
rsvg-convert -w 512 -h 512 "$T/mask.svg" -o public/icon-maskable.png
# Einfarbiges Symbol für Benachrichtigungen im Browser
sed 's/<rect[^>]*>//' "$T/square.svg" > "$T/mono.svg"
rsvg-convert -w 96 -h 96 "$T/mono.svg" -o public/badge.png
R=android/app/src/main/res
for d in mdpi:1 hdpi:1.5 xhdpi:2 xxhdpi:3 xxxhdpi:4; do
  n=${d%:*}; f=${d#*:}
  l=$(awk "BEGIN{print int(48*$f)}"); g=$(awk "BEGIN{print int(108*$f)}")
  rsvg-convert -w $l -h $l public/icon.svg -o $R/mipmap-$n/ic_launcher.png
  cp $R/mipmap-$n/ic_launcher.png $R/mipmap-$n/ic_launcher_round.png
  rsvg-convert -w $g -h $g "$T/fg.svg" -o $R/mipmap-$n/ic_launcher_foreground.png
done
