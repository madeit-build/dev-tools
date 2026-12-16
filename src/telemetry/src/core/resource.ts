import {
  resourceFromAttributes,
  type Resource,
} from "@opentelemetry/resources";
import type { Source } from "./request.ts";

export function resourceOf(source: Source): Resource {
  return resourceFromAttributes({
    ...source.attributes,
    "service.name": source.service,
    "host.name": source.host,
  });
}
