import React from 'react';
import Markdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkCjkFriendly from 'remark-cjk-friendly';
import remarkGfm from 'remark-gfm';

function coachMarkdownUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function MarkdownLink({ href, children }) {
  if (!href) return <span>{children}</span>;
  const inAndroid = window.AndroidApp?.isAndroidApp?.();
  return <a href={href} target={inAndroid ? undefined : '_blank'} rel="noopener noreferrer">{children}</a>;
}

const coachMarkdownComponents = {
  a: MarkdownLink,
  img: ({ src, alt }) => <MarkdownLink href={src}>{alt || '查看图片'}</MarkdownLink>,
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  table: ({ children }) => (
    <div className="coach-markdown-table" role="region" aria-label="回复表格" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
};

const coachMarkdownPlugins = [remarkGfm, remarkCjkFriendly, remarkBreaks];

window.CoachMarkdown = React.memo(function CoachMarkdown({ text }) {
  return (
    <div className="coach-markdown">
      <Markdown
        remarkPlugins={coachMarkdownPlugins}
        components={coachMarkdownComponents}
        urlTransform={coachMarkdownUrl}
        skipHtml
      >
        {text}
      </Markdown>
    </div>
  );
});
