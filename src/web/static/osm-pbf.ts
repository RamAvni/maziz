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

function readBase128VariantNumber(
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

async function readPbfChunkByType(
  pbf: Uint8Array<ArrayBuffer>,
  chunk: ProtoDefinitionOfVariableIdentifier,
  offset: number,
  idValue: number,
  typeValue: number,
) {
  let newOffset = offset;
  switch (chunk.type) {
    // Variant
    case 0: {
      if (!["int32", "int64"].includes(chunk.dataType))
        throw new Error(
          `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
        );

      const { decodedNumber, offset: resultOffset } = readBase128VariantNumber(
        pbf,
        newOffset,
      );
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
      const readNumber = readBase128VariantNumber(pbf, newOffset);
      const stringLength = readNumber.decodedNumber;
      newOffset = readNumber.offset;

      let result: ReadVariableIdentifiedDataResult;

      if (chunk.dataType === "string") {
        const compressedBytes = pbf.subarray(
          newOffset,
          newOffset + stringLength,
        );
        result = String.fromCharCode(...compressedBytes);
        newOffset += stringLength;
      } else if (chunk.dataType === "embedded message") {
        result = "temporary place holder for embedded message";
        console.log(
          `embedded message! length: ${stringLength}, offset: ${newOffset}`,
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

type ProtoDefinitionOfVariableIdentifier = {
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
  | {
      /** type == 2 => Length-Delimited */
      type: 2;
      dataType: "string" | "bytes" | "embedded message";
    }
  | {
      /** type == 5 => 32-bit */
      type: 5;
      dataType: "fixed32" | "sfixed32" | "float";
    }
);
type ReadVariableIdentifiedDataResult =
  | string
  | number
  | (string | number)[]
  | ArrayBuffer
  | ReadVariableIdentifiedDataResult[];
/** https://wiki.openstreetmap.org/wiki/PBF_Format#Format_example:~:text=Every%20piece%20of%20data%20is%20prefixed%20with%20an%20identifier%20that%20varies%20in%20size%20which%20we%20will%20call%20a%20variable%20identifier%2E */
async function readVariableIdentifiedData(
  pbf: Uint8Array<ArrayBuffer>,
  offset: number,
  orderedProtoDefinition: ProtoDefinitionOfVariableIdentifier[],
) {
  let newOffset = offset;
  const results: ReadVariableIdentifiedDataResult[] = [];
  for (let i = 0; i < orderedProtoDefinition.length; i++) {
    const readVariableIdentifier = readBase128VariantNumber(pbf, newOffset);
    const idValue = readVariableIdentifier.decodedNumber >> 3;
    const typeValue = readVariableIdentifier.decodedNumber & 0b00000111;
    const current = orderedProtoDefinition[i];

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
      if (!readChunk.result) continue;
      else i--;
    }
    newOffset = readChunk.newOffset;
    results.push(readChunk.result);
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
  const readChunk = await readVariableIdentifiedData(pbf, startsAt, [
    {
      id: 1,
      type: 2,
      dataType: "string",
      isOptional: false,
      isRepeating: false,
    }, // required string type = 1;
    {
      id: 3,
      type: 0,
      dataType: "int32",
      isOptional: false,
      isRepeating: false,
    }, // required int32 datasize = 3;
  ]);

  if (
    !(typeof readChunk.results[0] === "string") ||
    !(typeof readChunk.results[1] === "number")
  )
    throw new Error("Something went wrong during readingBlobHeader");

  return {
    type: readChunk.results[0],
    // indexdata: pbf.subarray(startsAt + typeLength, dataSizeStartsAt),
    datasize: readChunk.results[1],
  };
}

async function readBlobData(
  pbf: Uint8Array<ArrayBuffer>,
  startsAt: number,
  blobHeader: BlobHeader,
) {
  // https://wiki.openstreetmap.org/wiki/PBF_Format#Definition_of_the_OSMHeader_fileblock:~:text=message%20BlobHeader%20%7B
  return await readVariableIdentifiedData(pbf, startsAt, [
    { id: 2, type: 0, dataType: "int32", isOptional: true, isRepeating: false }, // optional int32 raw_size = 2; // When compressed, the uncompressed size
    // { id: 1, type: 2, dataType: "bytes", optional: true }, // TODO: suuport oneof
    { id: 3, type: 2, dataType: "bytes", isOptional: true, isRepeating: false },
  ]);
}

/** https://wiki.openstreetmap.org/wiki/PBF_Format#Definition_of_the_OSMHeader_fileblock:~:text=Definition%20of%20the%20OSMHeader%20fileblock */
async function readOSMHeaderBlock(
  buffer: Uint8Array<ArrayBuffer>,
  offset: number,
) {
  return await readVariableIdentifiedData(buffer, offset, [
    {
      id: 1,
      type: 2,
      dataType: "embedded message",
      isOptional: true,
      isRepeating: false,
    }, // optional HeaderBBox bbox = 1;

    /* Additional tags to aid in parsing this dataset */
    {
      id: 4,
      type: 2,
      dataType: "string",
      isOptional: false,
      isRepeating: true,
    }, //  *repeated string* required_features = 4;
    {
      id: 5,
      type: 2,
      dataType: "string",
      isOptional: false,
      isRepeating: true,
    }, //  *repeated string* optional_features = 5;
    {
      id: 16,
      type: 2,
      dataType: "string",
      isOptional: true,
      isRepeating: false,
    }, //  optional string writingprogram = 16;
    {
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
    {
      id: 32,
      type: 0,
      dataType: "int64",
      isOptional: true,
      isRepeating: false,
    }, //  optional int64 osmosis_replication_timestamp = 32;
    //  // replication sequence number (sequenceNumber in state.txt)
    {
      id: 33,
      type: 0,
      dataType: "int64",
      isOptional: true,
      isRepeating: false,
    }, //  optional int64 osmosis_replication_sequence_number = 33;
    //
    //  // replication base URL (from Osmosis's configuration.txt file)
    {
      id: 34,
      type: 2,
      dataType: "string",
      isOptional: true,
      isRepeating: false,
    }, //  optional string osmosis_replication_base_url = 34;
  ]);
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
    const blobData = await readBlobData(pbf, offset, blobHeader);
    console.log("blobData: ", blobData);
    if (!(blobData.results[1] instanceof ArrayBuffer))
      throw new Error("Expected blob to produce an uncompressed blob");
    const OSM_headerBlock = await readOSMHeaderBlock(
      new Uint8Array(blobData.results[1]),
      0,
    );
    offset += blobHeader.datasize;
  }
}
