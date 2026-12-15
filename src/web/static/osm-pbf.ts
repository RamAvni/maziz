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
  optional: boolean;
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
      dataType: "string" | "bytes";
    }
  | {
      /** type == 5 => 32-bit */
      type: 5;
      dataType: "fixed32" | "sfixed32" | "float";
    }
);
/** https://wiki.openstreetmap.org/wiki/PBF_Format#Format_example:~:text=Every%20piece%20of%20data%20is%20prefixed%20with%20an%20identifier%20that%20varies%20in%20size%20which%20we%20will%20call%20a%20variable%20identifier%2E */
async function readVariableIdentifiedData(
  pbf: Uint8Array<ArrayBuffer>,
  offset: number,
  orderedProtoDefinition: ProtoDefinitionOfVariableIdentifier[],
) {
  let result: string | number | null = null;
  let newOffset = offset;
  const results: (string | number)[] = [];
  for (let i = 0; i < orderedProtoDefinition.length; i++) {
    const rawVariableIdentifier = pbf[newOffset];
    const idValue = rawVariableIdentifier >> 3;
    const typeValue = rawVariableIdentifier & 0b00000111;
    const current = orderedProtoDefinition[i];

    if (!(current?.type === typeValue && current.id === idValue)) {
      if (current.optional)
        continue; // Incorrect Types, go on.
      else throw new Error(`Expected to find required ${current.id}`);
    }

    newOffset++;

    switch (current.type) {
      // Variant
      case 0: {
        if (current.dataType !== "int32")
          throw new Error(
            `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
          );

        const { decodedNumber, offset: resultOffset } =
          readBase128VariantNumber(pbf, newOffset);
        newOffset = resultOffset;

        results.push(decodedNumber);
        break;
      }
      // 64-bit
      case 1: {
        throw new Error(
          `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
        );
      }
      // Length-delimited
      case 2: {
        if (!["string", "bytes"].includes(current.dataType))
          throw new Error(
            `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
          );

        const { decodedNumber: stringLength, offset: newerOffset } =
          readBase128VariantNumber(pbf, newOffset);
        console.log("newoffset, neweroffset", newOffset, newerOffset);
        newOffset = newerOffset;

        let result = "";
        if (current.id === 1 /* string */) {
          const compressedBytes = pbf.subarray(
            newOffset,
            newOffset + stringLength,
          );
          result = String.fromCharCode(...compressedBytes);
        } else if (current.id === 3 /* z-lib bytes */) {
          const decompressionStream = new DecompressionStream("deflate");
          console.log("zlib length:", stringLength);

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
          result = new TextDecoder("utf8").decode(await response.arrayBuffer());
        } else {
          // if (current.id > 4)
          throw new Error("unsupported compression type!");
        }

        // const string = new TextDecoder("utf-8").decode(
        //   pbf.subarray(newOffset + 1, newOffset + 1 + stringLength),
        // );

        newOffset += stringLength;
        results.push(result);
        break;
      }
      // 32-bit
      case 5: {
        throw new Error(
          `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
        );
      }
    }
  }
  if (!results.length) {
    console.debug(orderedProtoDefinition);
    throw new Error(`something went wrong during readingVariableIdentifier`);
  } else if (newOffset < offset) throw new Error("offset did not continue");
  return { results, newOffset };
}

async function readBlobHeader(
  pbf: Uint8Array<ArrayBuffer>,
  startsAt: number,
): Promise<BlobHeader> {
  // https://wiki.openstreetmap.org/wiki/PBF_Format#Definition_of_the_OSMHeader_fileblock:~:text=message%20BlobHeader%20%7B
  const readChunk = await readVariableIdentifiedData(pbf, startsAt, [
    { id: 1, type: 2, dataType: "string", optional: false }, // required string type = 1;
    { id: 3, type: 0, dataType: "int32", optional: false }, // required int32 datasize = 3;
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
  return readVariableIdentifiedData(pbf, startsAt, [
    { id: 2, type: 0, dataType: "int32", optional: true }, // optional int32 raw_size = 2; // When compressed, the uncompressed size
    // { id: 1, type: 2, dataType: "bytes", optional: true }, // TODO: suuport oneof
    { id: 3, type: 2, dataType: "bytes", optional: true },
  ]);
}

export async function parsePbf(pbf: Uint8Array<ArrayBuffer>) {
  const view = new DataView(pbf.buffer, pbf.byteOffset, pbf.byteLength);
  for (let offset = 0; offset < pbf.length; offset++) {
    console.log("offset: ", offset);
    const headerLength = view.getUint32(offset); // headerLength is big-endian
    offset += 4;
    const blobHeader = await readBlobHeader(pbf, offset);
    console.log("offset: ", offset);
    console.log(blobHeader);
    offset += headerLength;
    // Read blob data
    console.log("offset: ", offset);
    const blobData = await readBlobData(pbf, offset, blobHeader);
    console.log("blobData: ", blobData);
    offset += blobHeader.datasize;
    console.log("offset: ", offset);
  }
}
