{{/* Chart name. */}}
{{- define "certdeck.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Fully qualified app name. Also passed to the app as RELEASE_NAME, the prefix of the Secrets it
creates (<fullname>-session-key, <fullname>-bootstrap-admin).
*/}}
{{- define "certdeck.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "certdeck.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "certdeck.selectorLabels" -}}
app.kubernetes.io/name: {{ include "certdeck.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "certdeck.labels" -}}
helm.sh/chart: {{ include "certdeck.chart" . }}
{{ include "certdeck.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "certdeck.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "certdeck.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{- define "certdeck.image" -}}
{{- printf "%s:%s" .Values.image.repository (default .Chart.AppVersion .Values.image.tag) }}
{{- end }}

{{/*
FR-RBAC-1: namespaces that get a Role + RoleBinding when rbac.namespaces is set: the listed
namespaces plus the cluster resource namespace (ClusterIssuer secrets), deduplicated.
Returns a JSON list; use with fromJsonArray.
*/}}
{{- define "certdeck.rbacNamespaces" -}}
{{- $namespaces := concat .Values.rbac.namespaces (list .Values.certManager.clusterResourceNamespace) | uniq }}
{{- toJson $namespaces }}
{{- end }}

{{/* ServiceAccount subject for bindings. */}}
{{- define "certdeck.subject" -}}
- kind: ServiceAccount
  name: {{ include "certdeck.serviceAccountName" . }}
  namespace: {{ .Release.Namespace }}
{{- end }}

{{/*
Rules for the namespaced cert-manager resources and Secrets (§10). Used in the ClusterRole
(all namespaces) or in one Role per namespace (FR-RBAC-1).
*/}}
{{- define "certdeck.namespacedRules" -}}
- apiGroups: [cert-manager.io]
  resources: [certificates, certificaterequests, issuers]
  verbs: [get, list, watch, create, update, patch, delete]
# Renew (Issuing condition) and approve/deny (Approved/Denied condition).
- apiGroups: [cert-manager.io]
  resources: [certificates/status, certificaterequests/status]
  verbs: [patch, update]
- apiGroups: [acme.cert-manager.io]
  resources: [orders, challenges]
  verbs: [get, list, watch, delete]
- apiGroups: [""]
  resources: [secrets]
  verbs: [get, list, watch, create, update, patch, delete]
{{- end }}

{{/* Rules that are always cluster-wide (§10, FR-RBAC-1). */}}
{{- define "certdeck.clusterRules" -}}
- apiGroups: [cert-manager.io]
  resources: [clusterissuers]
  verbs: [get, list, watch, create, update, patch, delete]
# cert-manager checks "approve" on the signer before accepting an Approved condition.
- apiGroups: [cert-manager.io]
  resources: [signers]
  resourceNames: [issuers.cert-manager.io/*, clusterissuers.cert-manager.io/*]
  verbs: [approve]
- apiGroups: [""]
  resources: [events, namespaces]
  verbs: [get, list, watch]
# FR-CM-1 (best effort): read the version label of the cert-manager Deployment. Cluster-scoped but
# limited to that one name, so the install works before cert-manager and its namespace exist
# (ADR-0005).
- apiGroups: [apps]
  resources: [deployments]
  resourceNames: [cert-manager]
  verbs: [get]
{{- end }}
