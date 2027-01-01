set -e
cd native/test
sed -n '1,/^\/\/ A part that the rest/p' drive.mjs | sed '$d' > signed-in.mjs
cat ../../try/run.mjs >> signed-in.mjs
