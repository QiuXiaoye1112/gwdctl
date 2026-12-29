#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

GWD_INSTALL_SOURCE_ONLY=1 source "${ROOT_DIR}/install.sh"

pass() { printf '[PASS] %s\n' "$*"; }
fail() { printf '[FAIL] %s\n' "$*" >&2; exit 1; }

assert_eq() {
  local actual="$1"
  local expected="$2"
  local msg="$3"
  [[ "$actual" == "$expected" ]] || fail "${msg}: got '${actual}', want '${expected}'"
}

assert_fails() {
  local msg="$1"
  shift
  if ("$@") >/dev/null 2>&1; then
    fail "${msg}: expected non-zero exit"
  fi
}

# detect_arch tests
assert_eq "$(detect_arch x86_64)" "amd64" "detect_arch x86_64"
assert_eq "$(detect_arch amd64)" "amd64" "detect_arch amd64"
assert_eq "$(detect_arch aarch64)" "arm64" "detect_arch aarch64"
assert_eq "$(detect_arch arm64)" "arm64" "detect_arch arm64"
assert_fails "detect_arch rejects i686" detect_arch i686
pass "detect_arch"

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

printf 'amd64-payload\n' > "${work_dir}/gwd-linux-amd64.gz"
printf 'arm64-payload\n' > "${work_dir}/gwd-linux-arm64.gz"
amd64_hash="$(sha256sum "${work_dir}/gwd-linux-amd64.gz" | awk '{print $1}')"
arm64_hash="$(sha256sum "${work_dir}/gwd-linux-arm64.gz" | awk '{print $1}')"
arm64_upper="$(printf '%s' "$arm64_hash" | tr 'a-f' 'A-F')"

# Standard two-space SHA256SUMS format
cat > "${work_dir}/SHA256SUMS" <<EOF
${amd64_hash}  gwd-linux-amd64.gz
${arm64_hash}  gwd-linux-arm64.gz
EOF

assert_eq "$(extract_sha256 "${work_dir}/SHA256SUMS" gwd-linux-amd64.gz)" "$amd64_hash" "extract amd64"
assert_eq "$(extract_sha256 "${work_dir}/SHA256SUMS" gwd-linux-arm64.gz)" "$arm64_hash" "extract arm64"
verify_sha256 "${work_dir}/gwd-linux-amd64.gz" "${work_dir}/SHA256SUMS" gwd-linux-amd64.gz
verify_sha256 "${work_dir}/gwd-linux-arm64.gz" "${work_dir}/SHA256SUMS" gwd-linux-arm64.gz
pass "standard SHA256SUMS verification"

# Binary-mode (*filename), uppercase digest, and CRLF line endings
printf '%s *gwd-linux-amd64.gz\r\n%s *gwd-linux-arm64.gz\r\n' "$amd64_hash" "$arm64_upper" > "${work_dir}/SHA256SUMS.crlf"
verify_sha256 "${work_dir}/gwd-linux-amd64.gz" "${work_dir}/SHA256SUMS.crlf" gwd-linux-amd64.gz
verify_sha256 "${work_dir}/gwd-linux-arm64.gz" "${work_dir}/SHA256SUMS.crlf" gwd-linux-arm64.gz
pass "binary-mode, uppercase, and CRLF SHA256SUMS verification"

# Tampered payload must fail
printf 'tampered\n' > "${work_dir}/gwd-linux-amd64-bad.gz"
assert_fails "tampered payload rejected" verify_sha256 "${work_dir}/gwd-linux-amd64-bad.gz" "${work_dir}/SHA256SUMS" gwd-linux-amd64.gz
pass "tampered payload rejection"

# Missing asset entry must fail
printf '%s  gwd-linux-amd64.gz\n' "$amd64_hash" > "${work_dir}/SHA256SUMS.only-amd64"
assert_fails "missing arm64 entry rejected" verify_sha256 "${work_dir}/gwd-linux-arm64.gz" "${work_dir}/SHA256SUMS.only-amd64" gwd-linux-arm64.gz
pass "missing asset rejection"

# Malformed / short hash must fail
printf 'deadbeef  gwd-linux-amd64.gz\n' > "${work_dir}/SHA256SUMS.malformed"
assert_fails "short hash rejected" verify_sha256 "${work_dir}/gwd-linux-amd64.gz" "${work_dir}/SHA256SUMS.malformed" gwd-linux-amd64.gz
pass "malformed hash rejection"

# Piping check (simulates `curl ... | bash`)
bash -n < "${ROOT_DIR}/install.sh"
pipe_out="$(GWD_INSTALL_SOURCE_ONLY=1 bash < "${ROOT_DIR}/install.sh")"
assert_eq "$pipe_out" "" "piped script with GWD_INSTALL_SOURCE_ONLY=1 does not execute main"
pass "pipe execution guard"

printf 'All install.sh tests passed.\n'
