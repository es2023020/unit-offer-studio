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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      brochure_pages: {
        Row: {
          created_at: string
          id: string
          image_path: string
          include_in_offer: boolean
          page_number: number
          page_type: string
          project_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          image_path: string
          include_in_offer?: boolean
          page_number: number
          page_type?: string
          project_id: string
        }
        Update: {
          created_at?: string
          id?: string
          image_path?: string
          include_in_offer?: boolean
          page_number?: number
          page_type?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "brochure_pages_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      building_types: {
        Row: {
          created_at: string
          floor_plan_path: string | null
          id: string
          name: string
          project_id: string
          specifications: Json
          updated_at: string
        }
        Insert: {
          created_at?: string
          floor_plan_path?: string | null
          id?: string
          name: string
          project_id: string
          specifications?: Json
          updated_at?: string
        }
        Update: {
          created_at?: string
          floor_plan_path?: string | null
          id?: string
          name?: string
          project_id?: string
          specifications?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "building_types_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      buildings: {
        Row: {
          building_type_id: string | null
          code: string
          created_at: string
          id: string
          master_plan_x: number | null
          master_plan_y: number | null
          project_id: string
          updated_at: string
        }
        Insert: {
          building_type_id?: string | null
          code: string
          created_at?: string
          id?: string
          master_plan_x?: number | null
          master_plan_y?: number | null
          project_id: string
          updated_at?: string
        }
        Update: {
          building_type_id?: string | null
          code?: string
          created_at?: string
          id?: string
          master_plan_x?: number | null
          master_plan_y?: number | null
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "buildings_building_type_id_fkey"
            columns: ["building_type_id"]
            isOneToOne: false
            referencedRelation: "building_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buildings_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          agent_contact: string
          agent_name: string
          client_email: string
          client_name: string
          client_phone: string
          created_at: string
          created_by: string
          id: string
          note: string
          offer_date: string
          project_id: string
          snapshot: Json
          unit_id: string | null
          valid_until: string
        }
        Insert: {
          agent_contact?: string
          agent_name?: string
          client_email?: string
          client_name: string
          client_phone?: string
          created_at?: string
          created_by: string
          id?: string
          note?: string
          offer_date?: string
          project_id: string
          snapshot: Json
          unit_id?: string | null
          valid_until: string
        }
        Update: {
          agent_contact?: string
          agent_name?: string
          client_email?: string
          client_name?: string
          client_phone?: string
          created_at?: string
          created_by?: string
          id?: string
          note?: string
          offer_date?: string
          project_id?: string
          snapshot?: Json
          unit_id?: string | null
          valid_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_plans: {
        Row: {
          applies_to_unit_ids: string[]
          created_at: string
          delivery_milestone: string
          discount_percent: number
          garage_installments: number
          id: string
          months_between_installments: number
          name: string
          project_id: string
          schedule_rows: Json
          start_date: string
          updated_at: string
          validity_end: string | null
          validity_start: string | null
        }
        Insert: {
          applies_to_unit_ids?: string[]
          created_at?: string
          delivery_milestone?: string
          discount_percent?: number
          garage_installments?: number
          id?: string
          months_between_installments?: number
          name: string
          project_id: string
          schedule_rows?: Json
          start_date: string
          updated_at?: string
          validity_end?: string | null
          validity_start?: string | null
        }
        Update: {
          applies_to_unit_ids?: string[]
          created_at?: string
          delivery_milestone?: string
          discount_percent?: number
          garage_installments?: number
          id?: string
          months_between_installments?: number
          name?: string
          project_id?: string
          schedule_rows?: Json
          start_date?: string
          updated_at?: string
          validity_end?: string | null
          validity_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_plans_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      projects: {
        Row: {
          brochure_pdf_path: string | null
          created_at: string
          created_by: string
          currency: string
          developer_email: string
          developer_name: string
          developer_phone: string
          disclaimer: string
          id: string
          location: string
          master_plan_path: string | null
          name: string
          status: string
          updated_at: string
        }
        Insert: {
          brochure_pdf_path?: string | null
          created_at?: string
          created_by: string
          currency?: string
          developer_email?: string
          developer_name?: string
          developer_phone?: string
          disclaimer?: string
          id?: string
          location?: string
          master_plan_path?: string | null
          name: string
          status?: string
          updated_at?: string
        }
        Update: {
          brochure_pdf_path?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          developer_email?: string
          developer_name?: string
          developer_phone?: string
          disclaimer?: string
          id?: string
          location?: string
          master_plan_path?: string | null
          name?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      units: {
        Row: {
          area: number
          bedrooms: number
          building_id: string
          code: string
          created_at: string
          delivery_period: string
          finishing: string
          floor: string
          garage_price: number
          id: string
          list_price: number
          maintenance_base: string
          maintenance_percent: number
          price_valid_until: string | null
          project_id: string
          status: string
          unit_number: string
          updated_at: string
        }
        Insert: {
          area?: number
          bedrooms?: number
          building_id: string
          code: string
          created_at?: string
          delivery_period?: string
          finishing?: string
          floor?: string
          garage_price?: number
          id?: string
          list_price?: number
          maintenance_base?: string
          maintenance_percent?: number
          price_valid_until?: string | null
          project_id: string
          status?: string
          unit_number?: string
          updated_at?: string
        }
        Update: {
          area?: number
          bedrooms?: number
          building_id?: string
          code?: string
          created_at?: string
          delivery_period?: string
          finishing?: string
          floor?: string
          garage_price?: number
          id?: string
          list_price?: number
          maintenance_base?: string
          maintenance_percent?: number
          price_valid_until?: string | null
          project_id?: string
          status?: string
          unit_number?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_building_id_fkey"
            columns: ["building_id"]
            isOneToOne: false
            referencedRelation: "buildings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "units_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "agent"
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
    Enums: {
      app_role: ["admin", "agent"],
    },
  },
} as const
