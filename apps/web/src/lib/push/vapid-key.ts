/** The public key Mission Control signs pushes with, as the bytes a browser subscribes with. */
export class VapidKey {
  /** Decodes the unpadded base64url form Mission Control serves. */
  static toBytes(publicKey: string): Uint8Array<ArrayBuffer> {
    const base64 = publicKey.replaceAll('-', '+').replaceAll('_', '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));

    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
}
