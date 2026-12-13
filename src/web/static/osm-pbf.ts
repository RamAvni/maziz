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
      dataType: "string";
    }
  | {
      /** type == 5 => 32-bit */
      type: 5;
      dataType: "fixed32" | "sfixed32" | "float";
    }
);
/** https://wiki.openstreetmap.org/wiki/PBF_Format#Format_example:~:text=Every%20piece%20of%20data%20is%20prefixed%20with%20an%20identifier%20that%20varies%20in%20size%20which%20we%20will%20call%20a%20variable%20identifier%2E */
function readVariableIdentifiedData(
  pbf: Uint8Array<ArrayBuffer>,
  offset: number,
  orderedProtoDefinitionPosibilities: ProtoDefinitionOfVariableIdentifier[],
) {
  const results: (string | number)[] = [];
  for (let i = 0; i < orderedProtoDefinitionPosibilities.length; i++) {
    const rawVariableIdentifier = pbf[offset];
    const idValue = rawVariableIdentifier >> 3;
    const typeValue = rawVariableIdentifier & 0b00000111;
    offset++;

    const current = orderedProtoDefinitionPosibilities[i];
    if (!(current?.type === typeValue && current.id === idValue))
      throw new Error(
        `Parsing error. Incorrect Assumed Data-Type. \n Expected to read element with id ${current.id} but got: ${idValue}`,
      );

    switch (current.type) {
      // Variant
      case 0: {
        if (current.dataType !== "int32")
          throw new Error(
            `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
          );

        let hasMore;
        let decodedNumber = 0;
        let i = 0;
        do {
          decodedNumber += (pbf[offset] & 0b01111111) * 2 ** (i * 7); // We shift using (2**n) because js turns shifted operands into 32-bit.
          hasMore = pbf[offset] & 0b10000000; // continuation flag
          offset++;
          i++;
        } while (hasMore);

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
        if (current.dataType !== "string")
          throw new Error(
            `not supported yet for decoding. variableIdentifier id: ${idValue}, type: ${typeValue}`,
          );

        const stringLength = pbf[offset];
        const string = String.fromCharCode(
          ...pbf.subarray(offset + 1, offset + 1 + stringLength),
        );
        offset += 1 + stringLength;
        results.push(string);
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
  return results;
}

function readBlobHeader(
  pbf: Uint8Array<ArrayBuffer>,
  startsAt: number,
): BlobHeader {
  // https://wiki.openstreetmap.org/wiki/PBF_Format#Definition_of_the_OSMHeader_fileblock:~:text=message%20BlobHeader%20%7B
  const readChunk = readVariableIdentifiedData(pbf, startsAt, [
    { id: 1, type: 2, dataType: "string" }, // required string type = 1;
    { id: 3, type: 0, dataType: "int32" }, // required int32 datasize = 3;
  ]);

  if (
    !(typeof readChunk[0] === "string") ||
    !(typeof readChunk[1] === "number")
  )
    throw new Error("Something went wrong during readingBlobHeader");

  return {
    type: readChunk[0],
    // indexdata: pbf.subarray(startsAt + typeLength, dataSizeStartsAt),
    datasize: readChunk[1],
  };
}

export function parsePbf(pbf: Uint8Array<ArrayBuffer>) {
  const view = new DataView(pbf.buffer, pbf.byteOffset, pbf.byteLength);
  for (let offset = 0; offset < pbf.length; offset++) {
    const headerLength = view.getUint32(offset); // headerLength is big-endian
    offset += 4;
    const blobHeader = readBlobHeader(pbf, offset);
    offset += headerLength;
    // Read blob data

    console.log(blobHeader);
  }
}
