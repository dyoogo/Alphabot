export interface AudioStatus {
  available: boolean;
  busy: boolean;
  engine: string;
  maxSeconds: number;
  message: string | null;
}
export interface AudioTranscription {
  transcript: string;
  seconds: number;
  wav: Uint8Array;
}
export interface MobileAudioResult {
  transcript: string;
  seconds: number;
}
