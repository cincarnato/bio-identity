<script setup lang="ts">
import {useMenu} from '../../composables/useMenu'
import {PropType} from "vue";
import type {IMenuItem} from "@drax/common-share";

const { isGranted, childrenGranted,hasChildrenGranted, itemText } = useMenu()

defineProps({
  menu: {
    type: Array as PropType<IMenuItem[]>,
    required: true
  }
});


</script>

<template>
  <v-list density="compact" color="primary" :prepend-gap="8" :indent="12" class="pa-3 sidebar-menu">
    <template v-for="(item,index) in menu" >

      <v-list-group
        v-if="isGranted(item) && item.children && hasChildrenGranted(item.children)"
        :value="index"
        :key="`group-${index}`"
      >

        <template v-slot:activator="{ props }">
          <v-list-item
            v-bind="props"
            :prepend-icon="item.icon"
            :title="itemText(item)"
            rounded="control"
          />
        </template>

        <v-list-item
          v-for="(child, i) in childrenGranted(item.children)"
          :key="`child-${index}-${i}`"
          :to="child.link"
          :prepend-icon="child.icon"
          :title="itemText(child)"
          rounded="control"
        />

      </v-list-group>


      <v-list-item
        v-else-if="isGranted(item) && !item.children"
        :to="item.link" exact
        :prepend-icon="item.icon"
        :title="itemText(item)"
        rounded="control"
        :key="`item-${index}`"
      />

    </template>
  </v-list>
</template>



<style scoped>
.sidebar-menu :deep(.v-list-item) {
  border-inline-start: 3px solid transparent;
}

.sidebar-menu :deep(.v-list-item--active) {
  border-inline-start-color: rgb(var(--v-theme-accent-foreground));
}

.sidebar-menu :deep(.v-list-item-title) {
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
