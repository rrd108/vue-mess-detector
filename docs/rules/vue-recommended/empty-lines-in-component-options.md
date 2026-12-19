# Empty Lines in Component Options

`emptyLinesInComponentOptions` warns when two adjacent options each span multiple lines and have no blank line between them. A blank line makes it easier to see where one option ends and the next begins.

The rule checks direct properties of `export default { ... }`, `defineComponent({ ... })`, and `new Vue({ ... })` in conventional Vue `<script>` blocks and standalone JavaScript and TypeScript files. It skips `<script setup>`, nested data objects, and unrelated declarations.

## Example that triggers a warning

Here `computed` starts immediately after `data` ends.

```js
export default {
  data() {
    return { count: 0 }
  },
  computed: {
    doubled() { return this.count * 2 },
  },
}
```

## Passing example

Insert a blank line between `data` and `computed`. Spaces and tabs on the blank line are fine. Single-line options such as `name` and `inheritAttrs` can stay together.

```js
export default {
  name: 'Counter',
  inheritAttrs: false,
  data() {
    return { count: 0 }
  },

  computed: {
    doubled() { return this.count * 2 },
  },
}
```

See the [Vue style guide on empty lines in component and instance options](https://vuejs.org/style-guide/rules-recommended.html#empty-lines-in-component-instance-options).
