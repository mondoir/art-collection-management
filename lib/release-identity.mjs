// The one release channel. Files that cannot import this module (Go, workflows,
// shell) repeat its values and are compared by a test.
export const releaseRepository = "mondoir/art-collection-management";
// GitHub's number for that repository. A repository that is deleted and created
// again, renamed or transferred under this name is not the channel.
export const releaseRepositoryId = 1514740170;
export const repositoryUrl = `https://github.com/${releaseRepository}`;
export const latestReleaseUrl = `https://api.github.com/repos/${releaseRepository}/releases/latest`;
// Installed host tools check this directory name. It identifies the package
// format, not the repository, so it must not follow a rename.
export const archivePrefix = "collection-manager-";
// The last version published by the earlier repository. Installations keep a
// version floor, so its numbers can never be used again.
export const lastEarlierVersion = "1.0.78";

const canonical = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
export function followsEarlierReleases(version) {
  if (typeof version !== "string" || !canonical.test(version)) return false;
  const next = version.split(".").map(Number);
  const last = lastEarlierVersion.split(".").map(Number);
  const place = next.findIndex((part, index) => part !== last[index]);
  return place !== -1 && next[place] > last[place];
}
