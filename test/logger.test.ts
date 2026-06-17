import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let logger: typeof import("../src/logger.js").logger;
let bootLog: typeof import("../src/logger.js").bootLog;
let bootWarn: typeof import("../src/logger.js").bootWarn;
let setBootVerbose: typeof import("../src/logger.js").setBootVerbose;
let isBootVerbose: typeof import("../src/logger.js").isBootVerbose;
let getBootBuffer: typeof import("../src/logger.js").getBootBuffer;

describe("Logger", () => {
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.resetModules();
    delete process.env["AGENTMEMORY_VERBOSE"];
    const mod = await import("../src/logger.js");
    logger = mod.logger;
    bootLog = mod.bootLog;
    bootWarn = mod.bootWarn;
    setBootVerbose = mod.setBootVerbose;
    isBootVerbose = mod.isBootVerbose;
    getBootBuffer = mod.getBootBuffer;
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  describe("logger.info/warn/error", () => {
    it("writes info messages to stderr", () => {
      logger.info("test message");
      expect(stderrSpy).toHaveBeenCalledWith(
        "[agentmemory] info test message\n",
      );
    });

    it("writes warn messages to stderr", () => {
      logger.warn("warning here");
      expect(stderrSpy).toHaveBeenCalledWith(
        "[agentmemory] warn warning here\n",
      );
    });

    it("writes error messages to stderr", () => {
      logger.error("error occurred");
      expect(stderrSpy).toHaveBeenCalledWith(
        "[agentmemory] error error occurred\n",
      );
    });

    it("includes JSON fields when provided", () => {
      logger.info("with fields", { key: "value", num: 42 });
      expect(stderrSpy).toHaveBeenCalledWith(
        '[agentmemory] info with fields {"key":"value","num":42}\n',
      );
    });

    it("omits fields when empty object", () => {
      logger.info("no fields", {});
      expect(stderrSpy).toHaveBeenCalledWith(
        "[agentmemory] info no fields\n",
      );
    });

    it("handles circular references gracefully", () => {
      const obj: Record<string, unknown> = {};
      obj.self = obj;
      logger.info("circular", obj);
      expect(stderrSpy).toHaveBeenCalledWith(
        "[agentmemory] info circular\n",
      );
    });

    it("handles stderr write errors gracefully", () => {
      stderrSpy.mockImplementation(() => {
        throw new Error("stderr broken");
      });
      expect(() => logger.info("should not throw")).not.toThrow();
    });
  });

  describe("bootLog", () => {
    it("buffers messages when not verbose", () => {
      setBootVerbose(false);
      bootLog("startup line 1");
      bootLog("startup line 2");
      expect(stderrSpy).not.toHaveBeenCalled();
      const buf = getBootBuffer();
      expect(buf).toContain("startup line 1");
      expect(buf).toContain("startup line 2");
    });

    it("writes to stderr when verbose", () => {
      setBootVerbose(true);
      bootLog("verbose line");
      expect(stderrSpy).toHaveBeenCalledWith(
        "[agentmemory] verbose line\n",
      );
    });

    it("handles stderr errors in verbose mode", () => {
      setBootVerbose(true);
      stderrSpy.mockImplementation(() => {
        throw new Error("broken");
      });
      expect(() => bootLog("should not throw")).not.toThrow();
    });
  });

  describe("bootWarn", () => {
    it("always writes to stderr regardless of verbose setting", () => {
      setBootVerbose(false);
      bootWarn("important warning");
      expect(stderrSpy).toHaveBeenCalledWith(
        "[agentmemory] warn important warning\n",
      );
    });

    it("handles stderr errors gracefully", () => {
      stderrSpy.mockImplementation(() => {
        throw new Error("broken");
      });
      expect(() => bootWarn("should not throw")).not.toThrow();
    });
  });

  describe("setBootVerbose / isBootVerbose", () => {
    it("defaults to false when env not set", () => {
      expect(isBootVerbose()).toBe(false);
    });

    it("can be toggled", () => {
      setBootVerbose(true);
      expect(isBootVerbose()).toBe(true);
      setBootVerbose(false);
      expect(isBootVerbose()).toBe(false);
    });
  });

  describe("getBootBuffer", () => {
    it("returns readonly array of buffered messages", () => {
      setBootVerbose(false);
      bootLog("msg1");
      bootLog("msg2");
      const buf = getBootBuffer();
      expect(buf.length).toBeGreaterThanOrEqual(2);
    });
  });
});
