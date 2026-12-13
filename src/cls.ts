import { computed, isReadable } from "@embra/reactivity";
import type { ClassInput, ClsResult } from "./types";

/**
 * Compose class names in order. Static inputs return a string; reactive inputs return a lazy
 * `computed` signal.
 *
 * @category Views & Control Flow
 */
export function cls<const T extends readonly ClassInput[]>(...inputs: T): ClsResult<T> {
  return (toClass(inputs) ?? computed(() => toClass(inputs, true) as string)) as ClsResult<T>;
}

function toClass(v: any, track?: boolean): string | null {
  if (typeof v === "string") {
    return v;
  }
  if (!v || typeof v !== "object") {
    return "";
  }
  if (isReadable(v)) {
    return track ? toClass(v.get(), true) : null;
  }
  let out = "";
  if (Array.isArray(v)) {
    for (const item of v) {
      const part = toClass(item, track);
      if (part === null) {
        return null;
      }
      if (part) {
        if (out) {
          out += " ";
        }
        out += part;
      }
    }
  } else {
    for (const key in v) {
      let val = v[key];
      if (isReadable(val)) {
        if (!track) {
          return null;
        }
        val = val.get();
      }
      if (val) {
        if (out) {
          out += " ";
        }
        out += key;
      }
    }
  }
  return out;
}
