# Third-Party Notices

OneLineEditor 包含、使用或基于以下第三方资源。本文件汇总它们的来源、许可与使用约束。

---

## QElectroTech Elements Collection

- **来源**：QElectroTech 项目, https://qelectrotech.org
- **使用位置**：`third_party/qelectrotech/10_electric/`
- **使用方式**：作为电气元件符号的素材来源。后续会通过脚本将 `.elmt` 文件转换为 SVG + 端口元数据，集成到本项目的元件库中。
- **License**：Creative Commons Attribution 3.0 (CC-BY 3.0)
  - 全文：https://creativecommons.org/licenses/by/3.0/
  - 上游声明：见 `third_party/qelectrotech/ELEMENTS.LICENSE`

### 署名（Attribution）

> Electrical symbols originally from the QElectroTech project (https://qelectrotech.org), distributed under the Creative Commons Attribution 3.0 License.
>
> 本产品中的电气元件符号源自 QElectroTech 项目（https://qelectrotech.org），依 CC-BY 3.0 许可使用。如有改动（例如适配 Web 渲染、调整端子坐标、统一多极符号的极间距、缩小 PLC 卡件的端子间距、为无引线的端子补短引线、转置方向），均为 OneLineEditor 项目所做的修改。

### 使用约束

1. **必须保留署名**：在产品的"关于"信息、文档或源代码注释中保留上述 attribution。
2. **必须声明修改**：经过转换/修改的元件 SVG 应在元数据中保留 "modified from QElectroTech original" 字样。
3. **不可暗示作者背书**：不得以任何方式暗示 QElectroTech 项目或其作者认可、推荐 OneLineEditor。
4. **禁止用作机器学习训练数据**：上游 ELEMENTS.LICENSE 显式禁止将 elements 文件用于训练 ML 模型。本项目不得、亦不得允许第三方将 `third_party/qelectrotech/` 下的 `.elmt` 文件或其衍生产物用于此目的。

### 注意

- **QElectroTech 应用程序本体**采用 GPLv2 license。本项目**不**包含或链接其应用代码，仅使用其 elements collection（CC-BY 3.0）。GPLv2 不波及本项目。

## Liberation Sans

- **来源**：Liberation Fonts, https://github.com/liberationfonts/liberation-fonts
- **使用位置**：`src/lib/text-outline-data.ts`（由 `scripts/build-text-outlines.mjs` 生成）
- **使用方式**：约 70 个符号（Δ、Ω、≥、√、→ 等）的字形轮廓与字符宽度，用于 PDF 导出时绘制内置字体缺少的字符。不包含字体文件。
- **License**：SIL Open Font License 1.1，https://openfontlicense.org

> Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine. Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation. This Font Software is licensed under the SIL Open Font License, Version 1.1.

```text
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007

PREAMBLE The goals of the Open Font License (OFL) are to stimulate
worldwide development of collaborative font projects, to support the font
creation efforts of academic and linguistic communities, and to provide
a free and open framework in which fonts may be shared and improved in
partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves.
The fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works.  The fonts and derivatives,
however, cannot be released under any other type of license.  The
requirement for fonts to remain under this license does not apply to
any document created using the fonts or their derivatives.



DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such.
This may include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components
as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting ? in part or in whole ?
any of the components of the Original Version, by changing formats or
by porting the Font Software to a new environment.

"Author" refers to any designer, engineer, programmer, technical writer
or other person who contributed to the Font Software.


PERMISSION & CONDITIONS

Permission is hereby granted, free of charge, to any person obtaining a
copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,in
   Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
   redistributed and/or sold with any software, provided that each copy
   contains the above copyright notice and this license. These can be
   included either as stand-alone text files, human-readable headers or
   in the appropriate machine-readable metadata fields within text or
   binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
   Name(s) unless explicit written permission is granted by the
   corresponding Copyright Holder. This restriction only applies to the
   primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
   Software shall not be used to promote, endorse or advertise any
   Modified Version, except to acknowledge the contribution(s) of the
   Copyright Holder(s) and the Author(s) or with their explicit written
   permission.

5) The Font Software, modified or unmodified, in part or in whole, must
   be distributed entirely under this license, and must not be distributed
   under any other license. The requirement for fonts to remain under
   this license does not apply to any document created using the Font
   Software.



TERMINATION
This license becomes null and void if any of the above conditions are not met.



DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT.  IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER
DEALINGS IN THE FONT SOFTWARE.
```
