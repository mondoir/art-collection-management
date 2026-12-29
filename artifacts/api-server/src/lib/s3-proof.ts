export interface VersionProof {
  versionId: string;
  size: number;
  checksum: string;
}

// Neither a successful PUT nor an ETag proves that this exact version is retrievable.
export function matchesVersion(headers: Headers, expected: VersionProof) {
  return Boolean(
    expected.versionId &&
    expected.versionId !== "null" &&
    headers.get("x-amz-version-id") === expected.versionId &&
    headers.get("x-amz-checksum-sha256") === expected.checksum &&
    headers.get("content-length") === String(expected.size),
  );
}
