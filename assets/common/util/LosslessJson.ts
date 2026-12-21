/** 解析 JSON，超出 JS 安全整数范围的整数保留为字符串，避免链上编号、金额丢精度 */
export function parseLosslessJson(json: string): any {
  let output = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < json.length;) {
    const char = json.charAt(i);
    if (inString) {
      output += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === "\"") inString = false;
      i++;
      continue;
    }
    if (char === "\"") {
      inString = true;
      output += char;
      i++;
      continue;
    }
    if (char === "-" || (char >= "0" && char <= "9")) {
      const start = i;
      while (i < json.length && /[0-9eE+.-]/.test(json.charAt(i))) i++;
      const token = json.slice(start, i);
      output += /^-?(0|[1-9]\d*)$/.test(token) && !Number.isSafeInteger(Number(token))
        ? JSON.stringify(token)
        : token;
      continue;
    }
    output += char;
    i++;
  }

  return JSON.parse(output);
}
