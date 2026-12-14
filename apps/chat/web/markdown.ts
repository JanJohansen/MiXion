// Shows the answer of a model. It can contain anything, also what somebody has fooled the model
// into writing. So it never brings HTML, and never loads anything from another server.

import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true }).disable("image");
markdown.renderer.rules.link_open = (tokens, index, options, _, self) => {
  tokens[index]!.attrSet("target", "_blank");
  tokens[index]!.attrSet("rel", "noreferrer noopener");
  return self.renderToken(tokens, index, options);
};

export const toHtml = (text: string): string => markdown.render(text);
