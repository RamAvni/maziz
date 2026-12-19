/**
 * Open Street Map PBF parser
 * See implementation details here: https://wiki.openstreetmap.org/wiki/PBF_Format
 *
 *
 */

interface BlobHeader {
  type: string;
  indexdata?: Uint8Array<ArrayBuffer>;
  datasize: number; // int32
}

interface Blob {
  raw_size;
}

function decodeBase128VariantNumber(
  array: Uint8Array<ArrayBuffer>,
  offset: number,
) {
  let hasMore: number;
  let decodedNumber = 0;
  let i = 0;
  do {
    decodedNumber += (array[offset] & 0b01111111) * 2 ** (i * 7); // We shift using (2**n) because js turns shifted operands into 32-bit.
    hasMore = array[offset] & 0b10000000; // continuation flag
    offset++;
    i++;
  } while (hasMore);

  return { decodedNumber, offset };
}

function decodeZigZag(array: Uint8Array<ArrayBuffer>, offset: number) {
  let hasMore: number;
  let decodedNumber = 0n;
  let i = 0;
  do {
    decodedNumber += BigInt(array[offset] & 0b01111111) * 2n ** BigInt(i * 7); // same logic as decodeBase128 function, even though we can use bitwise now
    hasMore = array[offset] & 0b10000000; // continuation flag
    offset++;
    i++;
  } while (hasMore);

  //	See decodeZigZag32 and decodeZigZag64: https://github.com/protocolbuffers/protobuf/blob/main/java/core/src/main/java/com/google/protobuf/CodedInputStream.java?utm_source=chatgpt.com
  decodedNumber = (decodedNumber >> 1n) ^ -(decodedNumber & 1n);

  return { decodedNumber, offset };
}

async function readPbfChunkByType(
  pbf: Uint8Array<ArrayBuffer>,
  chunk: ProtoDefinitionOfVariableIdentifier[keyof ProtoDefinitionOfVariableIdentifier],
  offset: number,
  idValue: number,
  typeValue: number,
): Promise<
  { result: number; newOffset: number } | { result: bigint; newOffset: number }
> {
  let newOffset = offset;
  switch (chunk.type) {
    // Variant
    case 0: {
      if (!["int32", "int64", "sint32", "sint64"].includes(chunk.dataType))
        throw new Error(
          `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}, dataType: ${chunk.dataType}`,
        );

      let decodedNumber;
      let resultOffset;
      if (["int32", "int64"].includes(chunk.dataType)) {
        const decodedBase128 = decodeBase128VariantNumber(pbf, newOffset);
        decodedNumber = decodedBase128.decodedNumber;
        resultOffset = decodedBase128.offset;
      } else if (["sint32", "sint64"].includes(chunk.dataType)) {
        const decodedZigZag = decodeZigZag(pbf, newOffset);
        decodedNumber = decodedZigZag.decodedNumber;
        resultOffset = decodedZigZag.offset;
      }

      newOffset = resultOffset;
      return { result: decodedNumber, newOffset };
    }
    // 64-bit
    case 1: {
      throw new Error(
        `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
      );
    }
    // Length-delimited
    case 2: {
      const readNumber = decodeBase128VariantNumber(pbf, newOffset);
      const stringLength = readNumber.decodedNumber;
      newOffset = readNumber.offset;

      let result;

      if (chunk.dataType === "string") {
        const compressedBytes = pbf.subarray(
          newOffset,
          newOffset + stringLength,
        );
        result = String.fromCharCode(...compressedBytes);
        newOffset += stringLength;
      } else if (chunk.dataType === "embedded message") {
        result = (
          await readVariableIdentifiedData(
            pbf,
            newOffset,
            chunk.embeddedMessage,
          )
        ).results;
        console.log(
          `embedded message! length: ${stringLength}, offset: ${newOffset}, message: `,
          chunk.embeddedMessage,
        );
        newOffset += stringLength;
      } else if (chunk.dataType === "bytes") {
        const decompressionStream = new DecompressionStream("deflate");

        const compressedBytes = pbf.subarray(
          newOffset,
          newOffset + stringLength,
        );

        // console.log("String.formcharCode: ", {
        //   result: String.fromCharCode(...compressedBytes),
        // }); TODO: see if this return the same thing sa the decompression shananigans, and if they return different stuff, then the decompression works

        const decompressedStream = new Blob([compressedBytes])
          .stream()
          .pipeThrough(decompressionStream);
        const response = new Response(decompressedStream);
        result = await response.arrayBuffer();
        newOffset += stringLength;
      } else {
        throw new Error("unsupported compression type!");
      }

      return { result, newOffset };
    }
    // 32-bit
    case 5: {
      throw new Error(
        `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
      );
    }
  }
}

type ProtoDefinitionOfVariableIdentifier = Record<
  string,
  {
    /**
			type == 0 => Variant 
			type == 1 => 64-bit 
			type == 2 => Length-Delimited 
			type == 5 => 32-bit 
			*/
    type: 0 | 1 | 2 | 5;
    /** The specific dataType of the data. */
    dataType: string;
    /** The order in the protobuf definition */
    id: number;
    /** Whether the definition is optional */
    isOptional: boolean;
    /** Whether the definition is several of the same data, one after another*/
    isRepeating: boolean;
  } & (
    | {
        /** type == 0 => Variant */
        type: 0;
        dataType:
          | "int32"
          | "int64"
          | "uint32"
          | "uint64"
          | "sint32"
          | "sint64"
          | "bool"
          | "enum";
      }
    | {
        /** type == 1 => 64-bit */
        type: 1;
        dataType: "fixed64" | "sfixed64" | "double";
      }
    | (
        | {
            /** type == 2 => Length-Delimited */
            type: 2;
            dataType: "string" | "bytes";
          }
        | {
            type: 2;
            dataType: "embedded message";
            embeddedMessage: ProtoDefinitionOfVariableIdentifier;
          }
      )
    | {
        /** type == 5 => 32-bit */
        type: 5;
        dataType: "fixed32" | "sfixed32" | "float";
      }
  )
>;
type ReadVariableIdentifiedDataResult =
  | string
  | number
  | bigint
  | (string | number)[]
  | ArrayBuffer
  | ReadVariableIdentifiedDataResult[];
/** https://wiki.openstreetmap.org/wiki/PBF_Format#Format_example:~:text=Every%20piece%20of%20data%20is%20prefixed%20with%20an%20identifier%20that%20varies%20in%20size%20which%20we%20will%20call%20a%20variable%20identifier%2E */
async function readVariableIdentifiedData(
  pbf: Uint8Array<ArrayBuffer>,
  offset: number,
  protoDefinition: ProtoDefinitionOfVariableIdentifier,
) {
  let newOffset = offset;
  const results: Record<string, ReadVariableIdentifiedDataResult> = {};
  const protoDefinitionEntries = Object.entries(protoDefinition);
  for (let i = 0; i < protoDefinitionEntries.length; i++) {
    const readVariableIdentifier = decodeBase128VariantNumber(pbf, newOffset);
    const idValue = readVariableIdentifier.decodedNumber >> 3;
    const typeValue = readVariableIdentifier.decodedNumber & 0b00000111;
    const [keyName, current] = protoDefinitionEntries[i];

    if (!(current?.type === typeValue && current.id === idValue)) continue;

    newOffset = readVariableIdentifier.offset;

    const readChunk = await readPbfChunkByType(
      pbf,
      current,
      newOffset,
      idValue,
      typeValue,
    );

    if (current.isRepeating) {
      if (!Array.isArray(results[keyName]))
        results[keyName] = [] as ReadVariableIdentifiedDataResult[];

      if (!readChunk.result) continue;
      else i--;

      (results[keyName] as ReadVariableIdentifiedDataResult[]).push(
        readChunk.result,
      );
    } else {
      results[keyName] = readChunk.result;
    }

    newOffset = readChunk.newOffset;
  }

  if (newOffset <= offset) throw new Error("offset did not continue");
  console.log("results:", results);
  return { results, newOffset };
}

async function readBlobHeader(
  pbf: Uint8Array<ArrayBuffer>,
  startsAt: number,
): Promise<BlobHeader> {
  // https://wiki.openstreetmap.org/wiki/PBF_Format#Definition_of_the_OSMHeader_fileblock:~:text=message%20BlobHeader%20%7B
  const readChunk = await readVariableIdentifiedData(pbf, startsAt, {
    type: {
      id: 1,
      type: 2,
      dataType: "string",
      isOptional: false,
      isRepeating: false,
    }, // required string type = 1;
    datasize: {
      id: 3,
      type: 0,
      dataType: "int32",
      isOptional: false,
      isRepeating: false,
    }, // required int32 datasize = 3;
  });

  if (
    !(typeof readChunk.results.type === "string") ||
    !(typeof readChunk.results.datasize === "number")
  )
    throw new Error("Something went wrong during readingBlobHeader");

  return {
    type: readChunk.results.type,
    // indexdata: pbf.subarray(startsAt + typeLength, dataSizeStartsAt),
    datasize: readChunk.results.datasize,
  };
}

async function readBlobData(pbf: Uint8Array<ArrayBuffer>, startsAt: number) {
  // https://wiki.openstreetmap.org/wiki/PBF_Format#Definition_of_the_OSMHeader_fileblock:~:text=message%20BlobHeader%20%7B
  return await readVariableIdentifiedData(pbf, startsAt, {
    raw_size: {
      id: 2,
      type: 0,
      dataType: "int32",
      isOptional: true,
      isRepeating: false,
    }, // optional int32 raw_size = 2; // When compressed, the uncompressed size
    // { id: 1, type: 2, dataType: "bytes", optional: true }, // TODO: suuport oneof
    data: {
      id: 3,
      type: 2,
      dataType: "bytes",
      isOptional: true,
      isRepeating: false,
    },
  });
}

/** https://wiki.openstreetmap.org/wiki/PBF_Format#Definition_of_the_OSMHeader_fileblock:~:text=Definition%20of%20the%20OSMHeader%20fileblock */
async function readOSMHeaderBlock(
  buffer: Uint8Array<ArrayBuffer>,
  offset: number,
) {
  return await readVariableIdentifiedData(buffer, offset, {
    bbox: {
      id: 1,
      type: 2,
      dataType: "embedded message",
      embeddedMessage: {
        left: {
          id: 1,
          type: 0,
          dataType: "sint64",
          isOptional: false,
          isRepeating: false,
        }, //required sint64 left = 1;
        right: {
          id: 2,
          type: 0,
          dataType: "sint64",
          isOptional: false,
          isRepeating: false,
        }, //required sint64 right = 2;
        top: {
          id: 3,
          type: 0,
          dataType: "sint64",
          isOptional: false,
          isRepeating: false,
        }, //required sint64 top = 3;
        bottom: {
          id: 4,
          type: 0,
          dataType: "sint64",
          isOptional: false,
          isRepeating: false,
        }, //required sint64 bottom = 4;
      },

      isOptional: true,
      isRepeating: false,
    }, // optional HeaderBBox bbox = 1;

    /* Additional tags to aid in parsing this dataset */
    required_features: {
      id: 4,
      type: 2,
      dataType: "string",
      isOptional: false,
      isRepeating: true,
    }, //  *repeated string* required_features = 4;
    optional_features: {
      id: 5,
      type: 2,
      dataType: "string",
      isOptional: false,
      isRepeating: true,
    }, //  *repeated string* optional_features = 5;
    writingprogram: {
      id: 16,
      type: 2,
      dataType: "string",
      isOptional: true,
      isRepeating: false,
    }, //  optional string writingprogram = 16;
    source: {
      id: 17,
      type: 2,
      dataType: "string",
      isOptional: true,
      isRepeating: false,
    }, //  optional string source = 17; // From the bbox field.

    //  /* Tags that allow continuing an Osmosis replication */
    //  // replication timestamp, expressed in seconds since the epoch,
    //  // otherwise the same value as in the "timestamp=..." field
    //  // in the state.txt file used by Osmosis
    osmosis_replication_timestamp: {
      id: 32,
      type: 0,
      dataType: "int64",
      isOptional: true,
      isRepeating: false,
    }, //  optional int64 osmosis_replication_timestamp = 32;
    //  // replication sequence number (sequenceNumber in state.txt)
    osmosis_replication_sequence_number: {
      id: 33,
      type: 0,
      dataType: "int64",
      isOptional: true,
      isRepeating: false,
    }, //  optional int64 osmosis_replication_sequence_number = 33;
    //
    //  // replication base URL (from Osmosis's configuration.txt file)
    osmosis_replication_base_url: {
      id: 34,
      type: 2,
      dataType: "string",
      isOptional: true,
      isRepeating: false,
    }, //  optional string osmosis_replication_base_url = 34;
  });
}

export async function parseOSMPbf(pbf: Uint8Array<ArrayBuffer>) {
  const view = new DataView(pbf.buffer, pbf.byteOffset, pbf.byteLength);
  for (let offset = 0; offset < pbf.length; offset++) {
    const headerLength = view.getUint32(offset); // headerLength is big-endian
    offset += 4;
    const blobHeader = await readBlobHeader(pbf, offset);
    console.log("blobHeader: ", blobHeader);
    offset += headerLength;
    // Read blob data
    const blobData = await readBlobData(pbf, offset);
    console.log("blobData: ", blobData);
    if (!(blobData.results.data instanceof ArrayBuffer))
      throw new Error("Expected blob to produce an uncompressed blob");
    const OSM_headerBlock = await readOSMHeaderBlock(
      new Uint8Array(blobData.results.data),
      0,
    );
    offset += blobHeader.datasize;
  }
}
