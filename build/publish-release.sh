#!/usr/bin/env bash
# Run only from the trusted main-branch release job after both native tests pass.
set -euo pipefail
: "${VERSION:?Missing version}" "${GITHUB_SHA:?Missing tested commit}" "${GITHUB_REPOSITORY:?Missing repository}" "${GITHUB_REF:?Missing ref}"
[[ "$GITHUB_REF" == refs/heads/main && "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
if [[ -e build/RELEASE-HOLD || -L build/RELEASE-HOLD ]]; then
  echo "::error::Public release blocked by build/RELEASE-HOLD."
  exit 1
fi
TAG="v$VERSION"
DMG="Mailane-$VERSION-universal.dmg"
test -s RELEASE-NOTES.md
head -n 1 RELEASE-NOTES.md | grep -Fx "# Mailane $TAG"
# Verify the exact expected filename and checksum, not a glob or another version.
(cd release && test -f "$DMG" && test -f SHA256SUMS.txt && test "$(wc -l < SHA256SUMS.txt)" -eq 1 && [[ "$(cut -c1-64 SHA256SUMS.txt)" =~ ^[0-9a-f]{64}$ ]] && test "$(cut -c65- SHA256SUMS.txt)" = "  $DMG" && sha256sum -c SHA256SUMS.txt)
# A failed API request must not be interpreted as 'no release'. Include drafts.
releases=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[] | [.tag_name, .draft, .prerelease] | @tsv')
existing=$(printf '%s\n' "$releases" | awk -F '\t' -v tag="$TAG" '$1==tag {print $2}')
if [[ "$existing" == false ]]; then echo "Release $TAG already published; keeping it unchanged."; exit 0; fi
if [[ -n "$existing" ]]; then echo "::error::Release $TAG already exists as a draft or has an unexpected state; review it manually."; exit 1; fi
main=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
if [[ "$main" != "$GITHUB_SHA" ]]; then echo 'A newer main commit exists; skipping this outdated release.'; exit 0; fi
refs=$(git ls-remote origin "refs/tags/$TAG" "refs/tags/$TAG^{}")
if [[ -n "$refs" ]]; then
  # An annotated tag is checked using its peeled commit; a lightweight tag directly.
  target=$(printf '%s\n' "$refs" | awk -v tag="refs/tags/$TAG" '$2==tag {direct=$1} $2==tag"^{}" {peeled=$1} END{print (peeled?peeled:direct)}')
  if [[ "$target" != "$GITHUB_SHA" ]]; then echo "::error::Tag $TAG points to a different commit; refusing to publish."; exit 1; fi
else
  # Non-force push: another writer cannot be silently overwritten.
  git push origin "$GITHUB_SHA:refs/tags/$TAG"
fi
# Publish the verified bytes under one version-independent asset name. Keep the
# versioned artifact and checksum for CI. Select only earlier published stable tags.
previous=$(printf '%s\n' "$releases" | awk -F '\t' '$2=="false" && $3=="false" && $1 ~ /^v[0-9]+\.[0-9]+\.[0-9]+$/ {print $1}' | sort -V | awk -v current="$TAG" 'BEGIN {split(substr(current,2),c,".")} {split(substr($0,2),v,"."); if (v[1]+0<c[1]+0 || (v[1]+0==c[1]+0 && (v[2]+0<c[2]+0 || (v[2]+0==c[2]+0 && v[3]+0<c[3]+0)))) previous=$0} END {print previous}')
if [[ -n "$previous" ]]; then
  notes="**Full Changelog**: https://github.com/$GITHUB_REPOSITORY/compare/$previous...$TAG"
else
  notes="**Full Changelog**: https://github.com/$GITHUB_REPOSITORY/commits/$TAG"
fi
PUBLIC_DMG="Mailane-Universal.dmg"
cp -- "release/$DMG" "release/$PUBLIC_DMG"
cmp -- "release/$DMG" "release/$PUBLIC_DMG"
# Release creation does not clobber an existing release or its assets.
gh release create "$TAG" "release/$PUBLIC_DMG" --repo "$GITHUB_REPOSITORY" --verify-tag --title "Mailane $TAG" --notes "$notes"
