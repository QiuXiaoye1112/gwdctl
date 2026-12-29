#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

arches_csv="amd64,arm64"
version=""
out_dir="${ROOT_DIR}/dist"
skip_frontend=0

usage() {
  cat <<'EOF'
Usage: scripts/build.sh [options]

Options:
  --arch <list>       Comma-separated target architectures (amd64,arm64). Default: amd64,arm64
  --version <ver>     Version string injected via ldflags. Default: exact git tag, latest tag, or dev
  --out <dir>         Output directory for .gz archives and SHA256SUMS. Default: ./dist
  --skip-frontend     Skip building/copying frontend; require backend/public/dist to be non-empty
  -h, --help          Show this help message
EOF
}

die() {
  printf '[ERR] %s\n' "$*" >&2
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --arch)
      [[ $# -ge 2 ]] || die "--arch requires a value"
      arches_csv="$2"
      shift 2
      ;;
    --version)
      [[ $# -ge 2 ]] || die "--version requires a value"
      version="$2"
      shift 2
      ;;
    --out)
      [[ $# -ge 2 ]] || die "--out requires a value"
      out_dir="$2"
      shift 2
      ;;
    --skip-frontend)
      skip_frontend=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "Unknown option: $1"
      ;;
  esac
done

IFS=',' read -r -a arches <<< "$arches_csv"
[[ ${#arches[@]} -gt 0 ]] || die "No target architectures specified."
for arch in "${arches[@]}"; do
  case "$arch" in
    amd64|arm64) ;;
    *) die "Unsupported architecture '${arch}'. Allowed values: amd64, arm64." ;;
  esac
done

if [[ -z "$version" ]]; then
  version="$(git -C "${ROOT_DIR}" describe --tags --exact-match 2>/dev/null \
    || git -C "${ROOT_DIR}" describe --tags --abbrev=0 2>/dev/null \
    || echo "dev")"
fi

mkdir -p "$out_dir"
out_dir="$(cd "$out_dir" && pwd)"

if [[ "$skip_frontend" -ne 1 ]]; then
  echo "[INFO] Building frontend..."
  if [[ ! -d "${ROOT_DIR}/frontend/node_modules" ]]; then
    pnpm --dir "${ROOT_DIR}/frontend" install --frozen-lockfile
  fi
  pnpm --dir "${ROOT_DIR}/frontend" build
  rm -rf "${ROOT_DIR}/backend/public/dist"
  mkdir -p "${ROOT_DIR}/backend/public/dist"
  cp -a "${ROOT_DIR}/frontend/dist/." "${ROOT_DIR}/backend/public/dist/"
fi

if [[ ! -d "${ROOT_DIR}/backend/public/dist" ]] || [[ -z "$(ls -A "${ROOT_DIR}/backend/public/dist")" ]]; then
  die "backend/public/dist is missing or empty."
fi

built_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
git_commit="$(git -C "${ROOT_DIR}" rev-parse --short HEAD 2>/dev/null || echo "unknown")"

ldflags="-s -w \
-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.BuiltAt=${built_at}' \
-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.GitCommit=${git_commit}' \
-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.Version=${version}' \
-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.WebVersion=${version}'"

host_os="$(uname -s)"
host_arch=""
case "$(uname -m)" in
  x86_64|amd64) host_arch="amd64" ;;
  aarch64|arm64) host_arch="arm64" ;;
esac

rm -f "${out_dir}/SHA256SUMS"
for arch in "${arches[@]}"; do
  rm -f "${out_dir}/gwd-linux-${arch}" "${out_dir}/gwd-linux-${arch}.gz"
  bin_path="${out_dir}/gwd-linux-${arch}"
  gz_path="${bin_path}.gz"

  echo "[INFO] Building backend for linux/${arch} (version=${version}, commit=${git_commit})..."
  (
    cd "${ROOT_DIR}/backend"
    CGO_ENABLED=0 GOOS=linux GOARCH="${arch}" \
      go build -trimpath -tags=jsoniter -ldflags="${ldflags}" -o "${bin_path}" .
  )

  if command -v readelf >/dev/null 2>&1; then
    if readelf -l "${bin_path}" 2>/dev/null | grep -q "Requesting program interpreter"; then
      die "Binary ${bin_path} is not statically linked."
    fi
  fi

  if command -v file >/dev/null 2>&1; then
    file_desc="$(file "${bin_path}")"
    case "$arch" in
      amd64) [[ "$file_desc" == *"x86-64"* ]] || die "Unexpected architecture for ${bin_path}: ${file_desc}" ;;
      arm64) [[ "$file_desc" == *"ARM aarch64"* ]] || die "Unexpected architecture for ${bin_path}: ${file_desc}" ;;
    esac
  fi

  if [[ "$host_os" == "Linux" && "$host_arch" == "$arch" ]]; then
    ver_out="$("${bin_path}" version)"
    echo "$ver_out"
    grep -qF "Version: ${version}" <<< "$ver_out" \
      || die "Smoke test failed: expected 'Version: ${version}' in output."
  fi

  gzip -9 -n -c "${bin_path}" > "${gz_path}"
  gzip -t "${gz_path}"
  rm -f "${bin_path}"
done

(
  cd "${out_dir}"
  LC_ALL=C sha256sum gwd-linux-*.gz > SHA256SUMS
  sha256sum -c SHA256SUMS
)

echo "[OK] Built artifacts in ${out_dir}:"
ls -lh "${out_dir}"
