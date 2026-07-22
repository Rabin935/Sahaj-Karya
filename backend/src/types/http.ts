import type { Request as ExpressRequest, ParamsFlatDictionary } from "express-serve-static-core";

/**
 * This project only ever declares named path params (`:id`), never wildcard
 * (`*splat`) segments, so req.params values are always plain strings at
 * runtime. @types/express 5 widens ParamsDictionary to `string | string[]`
 * to account for wildcard routes; ParamsFlatDictionary keeps every param a
 * plain string, which matches how this codebase actually uses req.params.
 */
export type Request = ExpressRequest<ParamsFlatDictionary>;
export type { Response, NextFunction } from "express";
