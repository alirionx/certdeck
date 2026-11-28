<script setup lang="ts">
import { useRoute } from 'vue-router';
import PageHeader from '../components/PageHeader.vue';

const route = useRoute();
</script>

<template>
  <v-container>
    <PageHeader :title="String(route.meta.title ?? '')" />
    <v-alert type="info" variant="tonal">This page is not implemented yet.</v-alert>
  </v-container>
</template>
