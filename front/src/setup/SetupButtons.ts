import {configureCrudButtons} from '@drax/crud-vue'

function setupButtons() {
  configureCrudButtons({
    defaults: {rounded: 'control'},
    buttons: {
      create: {color: 'primary', variant: 'flat'},
      createFromJson: {color: 'primary'},
      createOnTheFly: {color: 'primary', variant: 'flat'},
      delete: {color: 'error'},
      update: {color: 'primary'},
      view: {color: 'accent-foreground'},
    },
  })
}

export default setupButtons
export {setupButtons}
