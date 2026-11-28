export function canOfferStation(input: {
  actor: string; kitReceiver: string | null; destinationSupervisor: string;
  destinationOperator: string; previous: { acceptedByUserId: string | null; operatorUserId: string } | null;
}): boolean {
  if (input.actor === input.destinationOperator) return false;
  if (!input.previous) return input.actor === input.kitReceiver && input.actor === input.destinationSupervisor;
  return input.actor === input.previous.acceptedByUserId && input.actor === input.previous.operatorUserId;
}
export function canPeerReview(input: { operatorReview: boolean; requiresQC: boolean; hasNext: boolean; actor: string; sourceOperator: string | null; destinationOperator: string }): boolean {
  return input.operatorReview && !input.requiresQC && input.hasNext && input.sourceOperator !== null && input.actor !== input.sourceOperator && input.actor === input.destinationOperator;
}
