/** Thrown when a package cannot be read or is missing what Discrub needs. */
export class PackageParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PackageParseError';
  }
}
