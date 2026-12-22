import { TicketStatus, WorkPhotoDto, WorkPhotoStage } from '@anexticket/shared';

/** Maps a BEFORE / AFTER ticket attachment row to its DTO. */
export function toWorkPhotoDto(a: {
  id: string;
  stage: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number | null;
  confirmedAt: Date | null;
  createdAt: Date;
  capturedStatus?: string | null;
  clientCapturedAt?: Date | null;
}): WorkPhotoDto {
  return {
    id: a.id,
    stage: a.stage as WorkPhotoStage,
    fileName: a.originalName,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    uploadedAt: (a.confirmedAt ?? a.createdAt).toISOString(),
    capturedStatus: (a.capturedStatus as TicketStatus | null | undefined) ?? null,
    capturedAt: a.clientCapturedAt ? a.clientCapturedAt.toISOString() : null,
  };
}
