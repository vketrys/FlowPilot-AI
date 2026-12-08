import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

let workerSdk: NodeSDK | null = null;

export function initWorkerOpenTelemetry(): void {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint || workerSdk) {
    return;
  }

  workerSdk = new NodeSDK({
    serviceName: 'flowpilot-worker',
    traceExporter: new OTLPTraceExporter({
      url: endpoint,
    }),
  });

  workerSdk.start();
}
