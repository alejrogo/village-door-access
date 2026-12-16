const asRecord = (input: unknown): Record<string, unknown> => {
  if (input === undefined || input === null) {
    return {};
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Invalid input");
  }
  return input as Record<string, unknown>;
};

const optionalString = (
  record: Record<string, unknown>,
  field: string
): string | undefined => {
  const value = record[field];
  if (value === undefined) {
    return;
  }
  if (typeof value !== "string") {
    throw new TypeError(`Invalid ${field}`);
  }
  return value;
};

const requiredString = (
  record: Record<string, unknown>,
  field: string
): string => {
  const value = optionalString(record, field);
  if (value === undefined) {
    throw new Error(`Invalid ${field}`);
  }
  return value;
};

export const optionalLocationInput = (
  input: unknown
): { locationId?: string } => {
  const locationId = optionalString(asRecord(input), "locationId");
  return locationId === undefined ? {} : { locationId };
};

export const locationIdInput = (input: unknown): { locationId: string } => ({
  locationId: requiredString(asRecord(input), "locationId"),
});

export const registerVisitInput = (
  input: unknown
): {
  name: string;
  locationId: string;
  website?: string;
} => {
  const record = asRecord(input);
  const website = optionalString(record, "website");
  return {
    locationId: requiredString(record, "locationId"),
    name: requiredString(record, "name"),
    ...(website === undefined ? {} : { website }),
  };
};

export const passwordInput = (input: unknown): { password: string } => ({
  password: requiredString(asRecord(input), "password"),
});

export const locationNameInput = (input: unknown): { name: string } => ({
  name: requiredString(asRecord(input), "name"),
});

export const renameLocationInput = (
  input: unknown
): {
  locationId: string;
  name: string;
} => {
  const record = asRecord(input);
  return {
    locationId: requiredString(record, "locationId"),
    name: requiredString(record, "name"),
  };
};
