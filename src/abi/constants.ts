// ABI v1 frame magic, header sizes, and status/limit constants.



export const abiVersion = 1;


/** Records frame magic (`"YAND"`), little-endian. */
export const RECORDS_MAGIC = 0x59414e44;

/** Result frame magic (`"YANR"`), little-endian. */
export const RESULT_MAGIC = 0x59414e52;


export const RECORDS_HEADER_BYTES = 28;

export const RESULT_STATUS_OK = 0;

export const RESULT_STATUS_UNSUPPORTED = 1;

export const MAX_DIAGNOSTICS = 16;

export const MAX_DIAGNOSTIC_BYTES = 512;

export const MAX_RESULT_BYTES = 4 * 1024 * 1024;
