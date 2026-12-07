import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyleKit } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';

const blockTypes = ['paragraph', 'heading'];
const Indentation = Extension.create({
  name: 'mailIndentation',
  addGlobalAttributes() {
    return [{types: blockTypes, attributes: {indent: {
      default: 0,
      parseHTML: element => {
        const match = /^(\d+(?:\.\d+)?)px$/.exec(element.style.marginInlineStart || '');
        return match ? Math.max(0, Math.min(6, Math.round(Number(match[1]) / 24))) : 0;
      },
      renderHTML: attrs => attrs.indent ? {style: `margin-inline-start: ${24 * attrs.indent}px`} : {},
    }}}];
  },
  addCommands() {
    return { changeMailIndent: delta => ({state, tr, dispatch}) => {
      const {from, to, $from} = state.selection;
      const nodes = new Map();
      for (let d = $from.depth; d > 0; d--) {
        const n = $from.node(d);
        if (blockTypes.includes(n.type.name)) { nodes.set($from.before(d), n); break; }
      }
      state.doc.nodesBetween(from, to, (n, pos) => { if (blockTypes.includes(n.type.name)) nodes.set(pos,n); });
      let changed = false;
      for (const [pos,n] of nodes) {
        const indent = Math.max(0, Math.min(6, (n.attrs.indent || 0) + delta));
        if (indent === n.attrs.indent) continue;
        if (dispatch) tr.setNodeMarkup(pos, undefined, {...n.attrs, indent});
        changed = true;
      }
      return changed;
    }};
  },
});
// Images may enter the document only as locally selected raster data. The
// application also sanitizes pasted HTML before ProseMirror parses it.
const LocalImage = Image.extend({
  parseHTML() { return [{tag:'img[src]', getAttrs: el => /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(el.getAttribute('src') || '') ? null : false}]; },
});
window.createMailaneEditor = ({element, content, sanitize, onUpdate, onSelectionUpdate}) => new Editor({
  element, content, textDirection: 'auto', injectCSS: false,
  extensions: [
    StarterKit.configure({link:{openOnClick:false, autolink:false, linkOnPaste:false, defaultProtocol:'https', protocols:['mailto'], isAllowedUri: (url,ctx) => /^(https?:\/\/|mailto:)/i.test(url) && ctx.defaultValidate(url)}}),
    TextStyleKit,
    TextAlign.configure({types:blockTypes, alignments:['left','center','right','justify'], defaultAlignment:null}),
    LocalImage.configure({inline:true,allowBase64:true}),
    Indentation,
  ],
  editorProps: {
    attributes: {class:'rich-editor', role:'textbox', 'aria-multiline':'true', 'aria-label':'Message', dir:'auto', spellcheck:'true'},
    transformPastedHTML: sanitize,
    handleDrop: (_view,event) => { if(event.dataTransfer?.files?.length){event.preventDefault();return true;}return false; },
  },
  onUpdate, onSelectionUpdate,
});
