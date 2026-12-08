export class MessageFeedbackNotAllowedError extends Error {
  constructor(readonly messageId: string) {
    super("Feedback is only allowed on assistant messages.");
    this.name = "MessageFeedbackNotAllowedError";
  }
}
