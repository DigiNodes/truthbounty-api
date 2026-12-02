/**
 * Hash envelopes persisted by AuditStreamStore. These do not contain the
 * canonical event payload or release binding required by AuditStreamRecord.
 */
export interface StoredAuditStreamRecord {
  streamId: string;
  sequence: number;
  previousHash: string;
  payloadHash: string;
  hmacSignature: string;
  keyId: string;
  timestamp: string;
  createdAt: string;
}

export interface StoredAuditStreamCheckpoint {
  streamId: string;
  sequence: number;
  headHash: string;
  keyId: string;
  createdAt: string;
}
