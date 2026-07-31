declare module "qrcode" {
  function toDataURL(text: string, options?: object): Promise<string>;
  export default { toDataURL };
}
