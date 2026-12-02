#!/usr/bin/env bash

# EwVueComponent 站点构建 / 部署脚本
# 构建内容：组件库产物 + 文档站 + 演练场 + 落地页
#
# 用法：
#   bash deploy-all.sh                 # 构建并推送到 gh-pages
#   SKIP_DEPLOY=1 bash deploy-all.sh   # 只构建到 .site/，不推送
#
# 环境变量：
#   GITHUB_TOKEN    推送 gh-pages 使用的 token（CI 中由 Actions 注入）
#   DEPLOY_BRANCH   部署分支，默认 gh-pages
#   REPO_URL        仓库地址，默认 GitHub 仓库

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

SITE_DIR="$ROOT_DIR/.site"
BRANCH="${DEPLOY_BRANCH:-gh-pages}"
REPO_URL="${REPO_URL:-https://github.com/eveningwater/ew-vue-component.git}"

echo "🏗  构建组件库..."
pnpm run build
pnpm run playground:sync

echo "📚 构建文档站点..."
pnpm -C docs install --frozen-lockfile
pnpm -C docs run build

echo "🎮 构建演练场..."
pnpm -C playground install --frozen-lockfile
pnpm -C playground run build

echo "📁 组装站点..."
rm -rf "$SITE_DIR"
mkdir -p "$SITE_DIR/docs" "$SITE_DIR/playground"
cp -R docs/.vitepress/dist/. "$SITE_DIR/docs/"
cp -R playground/dist/. "$SITE_DIR/playground/"
cp scripts/landing.html "$SITE_DIR/index.html"
touch "$SITE_DIR/.nojekyll"

if [ "${SKIP_DEPLOY:-}" = "1" ]; then
  echo "✅ 站点已构建到 ${SITE_DIR}（SKIP_DEPLOY=1，未推送）"
  exit 0
fi

echo "🚀 推送到 $BRANCH 分支..."
cd "$SITE_DIR"
git init -q
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
git commit -q -m "Deploy site $(date -u +'%Y-%m-%d %H:%M:%S UTC')"
git branch -M "$BRANCH"

if [ -n "${GITHUB_TOKEN:-}" ]; then
  PUSH_URL="https://x-access-token:${GITHUB_TOKEN}@github.com/eveningwater/ew-vue-component.git"
else
  PUSH_URL="$REPO_URL"
fi

git push -f "$PUSH_URL" "$BRANCH"

cd "$ROOT_DIR"
rm -rf "$SITE_DIR"

echo "✅ 部署完成"
echo "🏠 主页: https://eveningwater.github.io/ew-vue-component/"
echo "📚 文档: https://eveningwater.github.io/ew-vue-component/docs/"
echo "🎮 演练场: https://eveningwater.github.io/ew-vue-component/playground/"