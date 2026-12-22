import { ChatAttachments } from '#lib/tasks/chat/chat-attachments.ts';

/** One picked image and the address its preview is drawn from. */
export interface PickedImage {
  key: number;
  file: File;
  previewUrl: string;
}

/**
 * The images on the message being written: each shows a preview until it is removed, sent or the composer goes away, and its preview address is released then. A file that breaks the limits is not added and leaves its reason in `refusal`. Read the properties inside a reactive scope.
 */
export class ChatAttachmentsSvelte {
  private pickedImages = $state.raw<readonly PickedImage[]>([]);
  private refusedWith = $state<string | null>(null);
  private pickedCount = 0;

  /** The images in the order they were added. */
  get picked(): readonly PickedImage[] {
    return this.pickedImages;
  }

  /** Why the last file was not added, or `null`. */
  get refusal(): string | null {
    return this.refusedWith;
  }

  /** Adds each file the limits allow, and keeps the reason for the last one they don't. */
  add(files: Iterable<File>): void {
    this.refusedWith = null;
    for (const file of files) {
      const refusal = ChatAttachments.refusalFor({
        held: this.pickedImages.length,
        file,
      });
      if (refusal !== null) {
        this.refusedWith = refusal;
        continue;
      }
      this.pickedCount += 1;
      this.pickedImages = [
        ...this.pickedImages,
        {
          key: this.pickedCount,
          file,
          previewUrl: URL.createObjectURL(file),
        },
      ];
    }
  }

  remove(key: number): void {
    const removed = this.pickedImages.find((image) => image.key === key);
    if (removed === undefined) return;
    URL.revokeObjectURL(removed.previewUrl);
    this.pickedImages = this.pickedImages.filter((image) => image.key !== key);
    this.refusedWith = null;
  }

  /** Drops the images that went with a message, keeping any added while it was on its way. */
  removeSent(sent: readonly PickedImage[]): void {
    for (const { key } of sent) this.remove(key);
  }

  /** Drops every image, releasing their previews. */
  clear(): void {
    this.removeSent(this.pickedImages);
    this.refusedWith = null;
  }
}
