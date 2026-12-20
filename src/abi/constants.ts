// ABI v1 frame magic, header sizes, and status/limit constants.



export const abiVersion = 1;


/** Records frame magic (`"YAND"`), little-endian. */
export const RECORDS_MAGIC = 0x59414e44;

/** Result frame magic (`"YANR"`), little-endian. */
export const RESULT_MAGIC = 0x59414e52;

/** Optional records-frame XDATA trailer magic (`"YADX"`, little-endian). */
export const XDATA_MAGIC = 0x58444159;


export const RECORDS_HEADER_BYTES = 28;

export const RESULT_STATUS_OK = 0;

export const RESULT_STATUS_UNSUPPORTED = 1;

export const MAX_DIAGNOSTICS = 16;

export const MAX_DIAGNOSTIC_BYTES = 512;

/**
 * Upper bound of one result frame (`YANR`) in bytes.
 *
 * Full-drawing spatial results for large drawings can exceed 4 MiB; 32 MiB
 * matches the semantics-frame bound and stays inside the host's count limits.
 */
export const MAX_RESULT_BYTES = 32 * 1024 * 1024;
