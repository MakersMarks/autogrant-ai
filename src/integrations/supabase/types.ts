export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      ai_gateway_state: {
        Row: {
          created_at: string
          model_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          model_id: string
          reason: string
        }
        Update: {
          created_at?: string
          model_id?: string
          reason?: string
        }
        Relationships: []
      }
      analytics_events: {
        Row: {
          created_at: string
          event_name: string
          event_type: string
          id: string
          path: string
          properties: NonNullable<Json>
          referrer: string | null
          session_id: string
          user_id: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_name: string
          event_type: string
          id?: string
          path: string
          properties?: NonNullable<Json>
          referrer?: string | null
          session_id: string
          user_id?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Update: {
          created_at?: string
          event_name?: string
          event_type?: string
          id?: string
          path?: string
          properties?: NonNullable<Json>
          referrer?: string | null
          session_id?: string
          user_id?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Relationships: []
      }
      applications: {
        Row: {
          amount: string
          created_at: string
          funder: string
          grant_id: string
          id: string
          name: string
          narrative: string
          plan: NonNullable<Json>
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: string
          created_at?: string
          funder: string
          grant_id: string
          id?: string
          name: string
          narrative?: string
          plan?: NonNullable<Json>
          status?: string
          user_id: string
        }
        Update: {
          amount?: string
          created_at?: string
          funder?: string
          grant_id?: string
          id?: string
          name?: string
          narrative?: string
          plan?: NonNullable<Json>
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      draft_jobs: {
        Row: {
          attempts: Json | null
          created_at: string
          id: string
          last_error: string | null
          manifest: Json | null
          program: NonNullable<Json>
          status: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: Json | null
          created_at?: string
          id?: string
          last_error?: string | null
          manifest?: Json | null
          program: NonNullable<Json>
          status?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          attempts?: Json | null
          created_at?: string
          id?: string
          last_error?: string | null
          manifest?: Json | null
          program?: NonNullable<Json>
          status?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "draft_jobs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      draft_sections: {
        Row: {
          content: string | null
          heading: string | null
          id: string
          idx: number | null
          job_id: string
          lease_expires_at: string | null
          lease_owner: string | null
          model: string | null
          prompt: string | null
          status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          heading?: string | null
          id?: string
          idx?: number | null
          job_id: string
          lease_expires_at?: string | null
          lease_owner?: string | null
          model?: string | null
          prompt?: string | null
          status?: string | null
          updated_at?: string
        }
        Update: {
          content?: string | null
          heading?: string | null
          id?: string
          idx?: number | null
          job_id?: string
          lease_expires_at?: string | null
          lease_owner?: string | null
          model?: string | null
          prompt?: string | null
          status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "draft_sections_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "draft_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      price_searches: {
        Row: {
          created_at: string
          found: boolean
          id: number
          month: string
          query: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          found?: boolean
          id?: number
          month: string
          query: string
        }
        Update: {
          created_at?: string
          found?: boolean
          id?: number
          month?: string
          query?: string
        }
        Relationships: []
      }
      product_prices: {
        Row: {
          checked_on: string
          created_at: string
          currency: string
          id: string
          industry: string
          price_cents: number
          product_key: string
          product_name: string
          product_url: string
          store_name: string
          variant: string
        }
        ComputedFields: never
        Insert: {
          checked_on: string
          created_at?: string
          currency?: string
          id?: string
          industry: string
          price_cents: number
          product_key: string
          product_name: string
          product_url: string
          store_name: string
          variant?: string
        }
        Update: {
          checked_on?: string
          created_at?: string
          currency?: string
          id?: string
          industry?: string
          price_cents?: number
          product_key?: string
          product_name?: string
          product_url?: string
          store_name?: string
          variant?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          annual_revenue: number | null
          autopilot: boolean
          business_address: string | null
          created_at: string
          demographics: string[]
          ein: string | null
          email: string | null
          employee_count: number | null
          entity_type: string
          formation_date: string | null
          funding_goal: string
          funding_purpose: string
          id: string
          income_band: string | null
          industry: string
          legal_name: string | null
          lifecycle_stage: string
          location: string
          months_in_business: number | null
          naics_code: string | null
          onboarded: boolean
          project_name: string
          sector_code: string
          state_of_formation: string | null
          uei: string | null
          updated_at: string
          voice_profile: string
          voice_sample: string
        }
        ComputedFields: never
        Insert: {
          annual_revenue?: number | null
          autopilot?: boolean
          business_address?: string | null
          created_at?: string
          demographics?: string[]
          ein?: string | null
          email?: string | null
          employee_count?: number | null
          entity_type?: string
          formation_date?: string | null
          funding_goal?: string
          funding_purpose?: string
          id: string
          income_band?: string | null
          industry?: string
          legal_name?: string | null
          lifecycle_stage?: string
          location?: string
          months_in_business?: number | null
          naics_code?: string | null
          onboarded?: boolean
          project_name?: string
          sector_code?: string
          state_of_formation?: string | null
          uei?: string | null
          updated_at?: string
          voice_profile?: string
          voice_sample?: string
        }
        Update: {
          annual_revenue?: number | null
          autopilot?: boolean
          business_address?: string | null
          created_at?: string
          demographics?: string[]
          ein?: string | null
          email?: string | null
          employee_count?: number | null
          entity_type?: string
          formation_date?: string | null
          funding_goal?: string
          funding_purpose?: string
          id?: string
          income_band?: string | null
          industry?: string
          legal_name?: string | null
          lifecycle_stage?: string
          location?: string
          months_in_business?: number | null
          naics_code?: string | null
          onboarded?: boolean
          project_name?: string
          sector_code?: string
          state_of_formation?: string | null
          uei?: string | null
          updated_at?: string
          voice_profile?: string
          voice_sample?: string
        }
        Relationships: []
      }
      site_grants: {
        Row: {
          amount_max: number | null
          amount_min: number | null
          application_method: string | null
          application_time_minutes: number | null
          award_ceiling: number | null
          award_floor: number | null
          close_date: string | null
          cost_sharing_percentage: number | null
          cost_sharing_required: boolean | null
          created_at: string | null
          deadline: string | null
          demographic_set_asides: string[] | null
          demographic_tags: string[] | null
          direct_apply_url: string | null
          directory_only: boolean | null
          eligible_entity_types: string[] | null
          eligible_states: string[] | null
          extracted_prompts: Json | null
          extraction_status: string | null
          funder: string | null
          funder_name: string | null
          funder_type: string
          geographic_restriction: string | null
          geographic_scope: Json | null
          grant_tier: string
          guidelines_url: string | null
          id: string
          is_free_to_apply: boolean | null
          is_rolling: boolean | null
          last_synced_at: string | null
          min_months_in_business: number | null
          official_application_url: string | null
          open_date: string | null
          pool_tier: string
          portal_url: string | null
          prerequisites: string[] | null
          required_documents: string[] | null
          requires_strict_demographic: boolean | null
          rubric_criteria: Json | null
          source_external_id: string | null
          source_solicitation_url: string | null
          source_system: string | null
          stage_tags: string[] | null
          states: string[] | null
          status: string
          summary_text: string | null
          title: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount_max?: number | null
          amount_min?: number | null
          application_method?: string | null
          application_time_minutes?: number | null
          award_ceiling?: number | null
          award_floor?: number | null
          close_date?: string | null
          cost_sharing_percentage?: number | null
          cost_sharing_required?: boolean | null
          created_at?: string | null
          deadline?: string | null
          demographic_set_asides?: string[] | null
          demographic_tags?: string[] | null
          direct_apply_url?: string | null
          directory_only?: boolean | null
          eligible_entity_types?: string[] | null
          eligible_states?: string[] | null
          extracted_prompts?: Json | null
          extraction_status?: string | null
          funder?: string | null
          funder_name?: string | null
          funder_type?: string
          geographic_restriction?: string | null
          geographic_scope?: Json | null
          grant_tier?: string
          guidelines_url?: string | null
          id: string
          is_free_to_apply?: boolean | null
          is_rolling?: boolean | null
          last_synced_at?: string | null
          min_months_in_business?: number | null
          official_application_url?: string | null
          open_date?: string | null
          pool_tier?: string
          portal_url?: string | null
          prerequisites?: string[] | null
          required_documents?: string[] | null
          requires_strict_demographic?: boolean | null
          rubric_criteria?: Json | null
          source_external_id?: string | null
          source_solicitation_url?: string | null
          source_system?: string | null
          stage_tags?: string[] | null
          states?: string[] | null
          status?: string
          summary_text?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          amount_max?: number | null
          amount_min?: number | null
          application_method?: string | null
          application_time_minutes?: number | null
          award_ceiling?: number | null
          award_floor?: number | null
          close_date?: string | null
          cost_sharing_percentage?: number | null
          cost_sharing_required?: boolean | null
          created_at?: string | null
          deadline?: string | null
          demographic_set_asides?: string[] | null
          demographic_tags?: string[] | null
          direct_apply_url?: string | null
          directory_only?: boolean | null
          eligible_entity_types?: string[] | null
          eligible_states?: string[] | null
          extracted_prompts?: Json | null
          extraction_status?: string | null
          funder?: string | null
          funder_name?: string | null
          funder_type?: string
          geographic_restriction?: string | null
          geographic_scope?: Json | null
          grant_tier?: string
          guidelines_url?: string | null
          id?: string
          is_free_to_apply?: boolean | null
          is_rolling?: boolean | null
          last_synced_at?: string | null
          min_months_in_business?: number | null
          official_application_url?: string | null
          open_date?: string | null
          pool_tier?: string
          portal_url?: string | null
          prerequisites?: string[] | null
          required_documents?: string[] | null
          requires_strict_demographic?: boolean | null
          rubric_criteria?: Json | null
          source_external_id?: string | null
          source_solicitation_url?: string | null
          source_system?: string | null
          stage_tags?: string[] | null
          states?: string[] | null
          status?: string
          summary_text?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      starter_pack_items: {
        Row: {
          id: string
          industry: string
          item_key: string
          label: string
          quantity: number
          search_query: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          industry: string
          item_key: string
          label: string
          quantity?: number
          search_query: string
          sort_order?: number
        }
        Update: {
          id?: string
          industry?: string
          item_key?: string
          label?: string
          quantity?: number
          search_query?: string
          sort_order?: number
        }
        Relationships: []
      }
      vault_documents: {
        Row: {
          category_tag: string | null
          created_at: string
          file_name: string
          grant_id: string | null
          id: string
          mime_type: string
          size_bytes: number
          slot_key: string
          storage_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category_tag?: string | null
          created_at?: string
          file_name: string
          grant_id?: string | null
          id?: string
          mime_type: string
          size_bytes: number
          slot_key: string
          storage_path: string
          user_id: string
        }
        Update: {
          category_tag?: string | null
          created_at?: string
          file_name?: string
          grant_id?: string | null
          id?: string
          mime_type?: string
          size_bytes?: number
          slot_key?: string
          storage_path?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
