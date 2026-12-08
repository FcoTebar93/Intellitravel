export class ConversationMessageNotFoundError extends Error {
  constructor(readonly messageId: string) {
    super("The conversation message was not found.");
    this.name = "ConversationMessageNotFoundError";
  }
}
