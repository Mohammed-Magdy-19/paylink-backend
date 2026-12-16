import { BillerFieldDefinition } from './biller-catalog.entity';
import {
  CatalogValidationError,
  InvalidFieldDefinitionError,
} from './biller-catalog.errors';

export class CatalogFieldValidator {
  assertValidDefinitions(
    definitions: readonly BillerFieldDefinition[],
  ): void {
    const seenKeys = new Set<string>();

    for (const def of definitions) {
      if (!def.key || def.key.trim().length === 0) {
        throw new InvalidFieldDefinitionError('Field definition key must not be empty');
      }
      if (seenKeys.has(def.key)) {
        throw new InvalidFieldDefinitionError(
          `Duplicate field definition key: ${def.key}`,
        );
      }
      seenKeys.add(def.key);

      if (def.minLength !== undefined && def.minLength < 0) {
        throw new InvalidFieldDefinitionError(
          `Field ${def.key} minLength must not be negative`,
        );
      }
      if (
        def.minLength !== undefined &&
        def.maxLength !== undefined &&
        def.minLength > def.maxLength
      ) {
        throw new InvalidFieldDefinitionError(
          `Field ${def.key} minLength (${def.minLength}) must not exceed maxLength (${def.maxLength})`,
        );
      }

      if (def.pattern !== undefined) {
        compileRegexSafely(def.key, def.pattern);
      }
    }
  }

  validate(
    definitions: readonly BillerFieldDefinition[],
    fields: unknown,
  ): Record<string, string> {
    this.assertValidDefinitions(definitions);

    if (!isPlainObject(fields)) {
      throw new CatalogValidationError({
        fields: ['fields must be a JSON object'],
      });
    }

    const errors: Record<string, string[]> = {};
    const byKey = new Map(definitions.map((def) => [def.key, def]));

    for (const key of Object.keys(fields)) {
      if (!byKey.has(key)) {
        errors[key] = [`Unknown field: ${key}`];
      }
    }

    const validated: Record<string, string> = {};

    for (const def of definitions) {
      const rawValue = fields[def.key];

      if (rawValue === undefined || rawValue === null) {
        if (def.required) {
          errors[def.key] = [`${def.label} is required`];
        }
        continue;
      }

      if (typeof rawValue !== 'string') {
        errors[def.key] = [`${def.label} must be a string`];
        continue;
      }

      const trimmed = rawValue.trim();
      if (def.required && trimmed.length === 0) {
        errors[def.key] = [`${def.label} is required`];
        continue;
      }

      const fieldErrors: string[] = [];
      if (def.minLength !== undefined && trimmed.length < def.minLength) {
        fieldErrors.push(
          `${def.label} must be at least ${def.minLength} characters`,
        );
      }
      if (def.maxLength !== undefined && trimmed.length > def.maxLength) {
        fieldErrors.push(
          `${def.label} must be at most ${def.maxLength} characters`,
        );
      }
      if (def.pattern !== undefined) {
        const regex = compileRegexSafely(def.key, def.pattern);
        if (!regex.test(trimmed)) {
          fieldErrors.push(`${def.label} does not match the required format`);
        }
      }

      if (fieldErrors.length > 0) {
        errors[def.key] = fieldErrors;
      } else {
        validated[def.key] = trimmed;
      }
    }

    if (Object.keys(errors).length > 0) {
      throw new CatalogValidationError(errors);
    }

    return validated;
  }
}

function compileRegexSafely(key: string, pattern: string): RegExp {
  try {
    return new RegExp(pattern);
  } catch {
    throw new InvalidFieldDefinitionError(
      `Invalid regular expression pattern for field ${key}`,
    );
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
