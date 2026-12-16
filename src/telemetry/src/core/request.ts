export type Attributes = Record<string, string | number | boolean>;

// Who is reporting. `scope` names the part of the program that measured, and
// is the service when left out.
export type Source = {
  service: string;
  host: string;
  scope?: string;
  attributes?: Attributes;
};

// One encoded OTLP export request, ready for post().
export type TelemetryRequest = {
  signal: "metrics" | "logs";
  body: Uint8Array;
  items: number;
};
