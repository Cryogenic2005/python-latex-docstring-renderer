# Change Log

All notable changes to the **Python LaTeX Docstring Renderer** extension will be documented in this file.

## [Unreleased]

### Added

- Inline LaTeX rendering for `$...$`, `\(...\)`, and Sphinx/reStructuredText `` :math:`...` ``.
- Display LaTeX rendering for `$$...$$`, `\[...\]`, Sphinx/reStructuredText `.. math::` blocks, and standalone LaTeX math environments (`matrix`, `bmatrix`, `pmatrix`, `vmatrix`, `align`, `aligned`, `cases`, `equation`, `gather`, etc.).
- Self-contained, theme-aware SVG rendering powered by lazy-loaded MathJax (`mathjax-full`) with an in-memory LRU cache.
- Automatic skipping of inline code spans, fenced code blocks, doctests (`>>>`), and currency heuristics.
- Graceful fallback formatting with optional error hints for malformed LaTeX expressions.
- Extension settings for `enabled`, `displayMode`, `foregroundColor`, `backgroundColor`, `scale`, and `showErrorHint`.
