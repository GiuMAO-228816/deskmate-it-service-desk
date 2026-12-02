declare module 'pdf-parse' {
  const pdf: (buffer: Buffer) => Promise<{ text: string; numpages: number; info: unknown }>;
  export default pdf;
}
