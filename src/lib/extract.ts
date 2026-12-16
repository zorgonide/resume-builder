import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { InputError, MAX_FILE_BYTES, MAX_TEXT_LENGTH } from "./contracts";

export async function extractCv(file: File): Promise<string> {
  if (!file.size) throw new InputError("The uploaded CV is empty.");
  if (file.size > MAX_FILE_BYTES) throw new InputError("Your CV must be 3 MB or smaller.", 413);
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension !== "pdf" && extension !== "docx") {
    throw new InputError("Please upload a PDF or DOCX file. Older .doc files are not supported.");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  let text: string;
  try {
    if (extension === "pdf") {
      if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
        throw new InputError("This file is not a valid PDF.");
      }
      const pdf = await getDocumentProxy(new Uint8Array(bytes), { maxImageSize: 1_000_000 });
      try {
        if (pdf.numPages > 20) throw new InputError("Please use a CV with 20 pages or fewer.");
        text = (await extractText(pdf, { mergePages: true })).text;
      } finally {
        await pdf.loadingTask.destroy();
      }
    } else {
      if (bytes.length < 2 || bytes.readUInt16BE(0) !== 0x504b) throw new InputError("This file is not a valid DOCX document.");
      text = (await mammoth.extractRawText({ buffer: bytes })).value;
    }
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError("Could not read this CV. Use an unencrypted, text-based PDF or a valid DOCX.", 400, { cause: error });
  }
  text = text.replace(/\u0000/g, "").trim();
  if (text.length < 50) throw new InputError("Not enough readable text was found. Scanned PDFs need OCR first; try a DOCX or text-based PDF.");
  if (text.length > MAX_TEXT_LENGTH) throw new InputError(`Your CV is too long. Use fewer than ${MAX_TEXT_LENGTH.toLocaleString()} characters.`);
  return text;
}
