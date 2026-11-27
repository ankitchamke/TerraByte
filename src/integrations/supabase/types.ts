export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      equipment: {
        Row: {
          archived_at: string | null;
          baseline_established_at: string;
          baseline_hours: number;
          created_at: string;
          demo_code: string | null;
          farmer_id: string;
          hours_updated_at: string | null;
          hours_updated_by: string | null;
          id: string;
          is_immobile: boolean;
          last_meter_source: string | null;
          maintenance_profile: string;
          make: string;
          model: string;
          operating_hours: number;
          photo_url: string | null;
          primary_crop: string | null;
          serial_number: string;
          status: Database["public"]["Enums"]["equipment_status"];
          type: Database["public"]["Enums"]["equipment_type"];
          updated_at: string;
          year: number | null;
        };
        Insert: {
          archived_at?: string | null;
          baseline_established_at?: string;
          baseline_hours?: number;
          created_at?: string;
          demo_code?: string | null;
          farmer_id: string;
          hours_updated_at?: string | null;
          hours_updated_by?: string | null;
          id?: string;
          is_immobile?: boolean;
          last_meter_source?: string | null;
          maintenance_profile?: string;
          make: string;
          model: string;
          operating_hours?: number;
          photo_url?: string | null;
          primary_crop?: string | null;
          serial_number: string;
          status?: Database["public"]["Enums"]["equipment_status"];
          type: Database["public"]["Enums"]["equipment_type"];
          updated_at?: string;
          year?: number | null;
        };
        Update: {
          archived_at?: string | null;
          baseline_established_at?: string;
          baseline_hours?: number;
          created_at?: string;
          demo_code?: string | null;
          farmer_id?: string;
          hours_updated_at?: string | null;
          hours_updated_by?: string | null;
          id?: string;
          is_immobile?: boolean;
          last_meter_source?: string | null;
          maintenance_profile?: string;
          make?: string;
          model?: string;
          operating_hours?: number;
          photo_url?: string | null;
          primary_crop?: string | null;
          serial_number?: string;
          status?: Database["public"]["Enums"]["equipment_status"];
          type?: Database["public"]["Enums"]["equipment_type"];
          updated_at?: string;
          year?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "equipment_farmer_id_fkey";
            columns: ["farmer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_hours_updated_by_fkey";
            columns: ["hours_updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      equipment_hour_corrections: {
        Row: {
          created_at: string;
          current_hours_at_request: number;
          equipment_id: string;
          evidence_reference: string | null;
          id: string;
          is_admin_moderation: boolean;
          moderation_category: string | null;
          proposed_hours: number;
          reason: string;
          repair_request_id: string | null;
          requested_by: string | null;
          requested_by_role: string;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
        };
        Insert: {
          created_at?: string;
          current_hours_at_request: number;
          equipment_id: string;
          evidence_reference?: string | null;
          id?: string;
          is_admin_moderation?: boolean;
          moderation_category?: string | null;
          proposed_hours: number;
          reason: string;
          repair_request_id?: string | null;
          requested_by?: string | null;
          requested_by_role: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
        };
        Update: {
          created_at?: string;
          current_hours_at_request?: number;
          equipment_id?: string;
          evidence_reference?: string | null;
          id?: string;
          is_admin_moderation?: boolean;
          moderation_category?: string | null;
          proposed_hours?: number;
          reason?: string;
          repair_request_id?: string | null;
          requested_by?: string | null;
          requested_by_role?: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "equipment_hour_corrections_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_hour_corrections_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_hour_corrections_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_hour_corrections_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      equipment_hour_logs: {
        Row: {
          correction_id: string | null;
          created_at: string;
          entry_type: string;
          equipment_id: string;
          id: string;
          notes: string | null;
          previous_hours: number;
          recorded_hours: number;
          repair_request_id: string | null;
          submitted_by: string | null;
          submitted_by_role: string;
        };
        Insert: {
          correction_id?: string | null;
          created_at?: string;
          entry_type: string;
          equipment_id: string;
          id?: string;
          notes?: string | null;
          previous_hours: number;
          recorded_hours: number;
          repair_request_id?: string | null;
          submitted_by?: string | null;
          submitted_by_role: string;
        };
        Update: {
          correction_id?: string | null;
          created_at?: string;
          entry_type?: string;
          equipment_id?: string;
          id?: string;
          notes?: string | null;
          previous_hours?: number;
          recorded_hours?: number;
          repair_request_id?: string | null;
          submitted_by?: string | null;
          submitted_by_role?: string;
        };
        Relationships: [
          {
            foreignKeyName: "equipment_hour_logs_correction_id_fkey";
            columns: ["correction_id"];
            isOneToOne: false;
            referencedRelation: "equipment_hour_corrections";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_hour_logs_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_hour_logs_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_hour_logs_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          created_at: string;
          id: string;
          is_read: boolean;
          link_target: string | null;
          notification_text: string;
          recipient_role: Database["public"]["Enums"]["user_role"];
          recipient_user_id: string | null;
        };
        Insert: {
          created_at?: string;
          id?: string;
          is_read?: boolean;
          link_target?: string | null;
          notification_text: string;
          recipient_role: Database["public"]["Enums"]["user_role"];
          recipient_user_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_read?: boolean;
          link_target?: string | null;
          notification_text?: string;
          recipient_role?: Database["public"]["Enums"]["user_role"];
          recipient_user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_recipient_user_id_fkey";
            columns: ["recipient_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          auth_user_id: string | null;
          clerk_user_id: string | null;
          created_at: string;
          demo_code: string | null;
          email: string | null;
          full_name: string;
          id: string;
          phone: string | null;
          role: Database["public"]["Enums"]["user_role"];
          updated_at: string;
          village: string | null;
        };
        Insert: {
          auth_user_id?: string | null;
          clerk_user_id?: string | null;
          created_at?: string;
          demo_code?: string | null;
          email?: string | null;
          full_name: string;
          id?: string;
          phone?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          updated_at?: string;
          village?: string | null;
        };
        Update: {
          auth_user_id?: string | null;
          clerk_user_id?: string | null;
          created_at?: string;
          demo_code?: string | null;
          email?: string | null;
          full_name?: string;
          id?: string;
          phone?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          updated_at?: string;
          village?: string | null;
        };
        Relationships: [];
      };
      profile_contacts: {
        Row: {
          phone: string | null;
          profile_id: string;
          updated_at: string;
          village: string | null;
        };
        Insert: {
          phone?: string | null;
          profile_id: string;
          updated_at?: string;
          village?: string | null;
        };
        Update: {
          phone?: string | null;
          profile_id?: string;
          updated_at?: string;
          village?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profile_contacts_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profile_auth_secrets: {
        Row: {
          auth_user_id: string | null;
          clerk_user_id: string | null;
          created_at: string;
          demo_code: string | null;
          email: string | null;
          profile_id: string;
          updated_at: string;
        };
        Insert: {
          auth_user_id?: string | null;
          clerk_user_id?: string | null;
          created_at?: string;
          demo_code?: string | null;
          email?: string | null;
          profile_id: string;
          updated_at?: string;
        };
        Update: {
          auth_user_id?: string | null;
          clerk_user_id?: string | null;
          created_at?: string;
          demo_code?: string | null;
          email?: string | null;
          profile_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profile_auth_secrets_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      quote_items: {
        Row: {
          catalog_part_id: string | null;
          created_at: string;
          id: string;
          part_name: string;
          part_source: string;
          part_spec: string | null;
          quantity: number;
          quote_id: string;
          unit_price: number;
        };
        Insert: {
          catalog_part_id?: string | null;
          created_at?: string;
          id?: string;
          part_name: string;
          part_source?: string;
          part_spec?: string | null;
          quantity?: number;
          quote_id: string;
          unit_price?: number;
        };
        Update: {
          catalog_part_id?: string | null;
          created_at?: string;
          id?: string;
          part_name?: string;
          part_source?: string;
          part_spec?: string | null;
          quantity?: number;
          quote_id?: string;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "quote_items_quote_id_fkey";
            columns: ["quote_id"];
            isOneToOne: false;
            referencedRelation: "quotes";
            referencedColumns: ["id"];
          },
        ];
      };
      quotes: {
        Row: {
          created_at: string;
          estimated_completion: string;
          id: string;
          labour_amount: number;
          labour_description: string;
          repair_request_id: string;
          sent_at: string;
          status: Database["public"]["Enums"]["quote_status"];
          tax_percent: number;
          technician_id: string;
          updated_at: string;
          version: number;
          warranty_terms: string | null;
        };
        Insert: {
          created_at?: string;
          estimated_completion: string;
          id?: string;
          labour_amount?: number;
          labour_description: string;
          repair_request_id: string;
          sent_at?: string;
          status?: Database["public"]["Enums"]["quote_status"];
          tax_percent?: number;
          technician_id: string;
          updated_at?: string;
          version?: number;
          warranty_terms?: string | null;
        };
        Update: {
          created_at?: string;
          estimated_completion?: string;
          id?: string;
          labour_amount?: number;
          labour_description?: string;
          repair_request_id?: string;
          sent_at?: string;
          status?: Database["public"]["Enums"]["quote_status"];
          tax_percent?: number;
          technician_id?: string;
          updated_at?: string;
          version?: number;
          warranty_terms?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "quotes_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quotes_technician_id_fkey";
            columns: ["technician_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      repair_messages: {
        Row: {
          created_at: string;
          id: string;
          is_read: boolean;
          message_text: string;
          recipient_id: string;
          repair_request_id: string;
          sender_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          is_read?: boolean;
          message_text: string;
          recipient_id: string;
          repair_request_id: string;
          sender_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_read?: boolean;
          message_text?: string;
          recipient_id?: string;
          repair_request_id?: string;
          sender_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "repair_messages_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_messages_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_messages_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      repair_notes: {
        Row: {
          author_id: string;
          created_at: string;
          id: string;
          is_internal: boolean;
          note_text: string;
          repair_request_id: string;
        };
        Insert: {
          author_id: string;
          created_at?: string;
          id?: string;
          is_internal?: boolean;
          note_text: string;
          repair_request_id: string;
        };
        Update: {
          author_id?: string;
          created_at?: string;
          id?: string;
          is_internal?: boolean;
          note_text?: string;
          repair_request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "repair_notes_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_notes_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      repair_dispatch_locations: {
        Row: {
          accuracy: number | null;
          captured_at: string;
          created_at: string;
          id: string;
          latitude: number;
          longitude: number;
          repair_request_id: string;
        };
        Insert: {
          accuracy?: number | null;
          captured_at?: string;
          created_at?: string;
          id?: string;
          latitude: number;
          longitude: number;
          repair_request_id: string;
        };
        Update: {
          accuracy?: number | null;
          captured_at?: string;
          created_at?: string;
          id?: string;
          latitude?: number;
          longitude?: number;
          repair_request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "repair_dispatch_locations_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: true;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      repair_requests: {
        Row: {
          assessment: Json;
          cancellation_admin_response: string | null;
          cancellation_note: string | null;
          cancellation_previous_status: Database["public"]["Enums"]["repair_status"] | null;
          cancellation_reason: string | null;
          cancellation_requested_at: string | null;
          cancellation_requested_by: string | null;
          clarification_note: string | null;
          completion_details: Json | null;
          created_at: string;
          declined_by: string[];
          description: string;
          equipment_id: string;
          farmer_id: string;
          id: string;
          is_testing: boolean;
          job_number: string;
          location: string;
          parts_hold: Json | null;
          photos: string[];
          status: Database["public"]["Enums"]["repair_status"];
          status_since: string;
          symptoms: string[];
          technician_id: string | null;
          updated_at: string;
          verified_at: string | null;
          facility_id: string | null;
          load_test_passed: boolean | null;
          load_test_notes: string | null;
          load_tested_at: string | null;
          load_tested_by: string | null;
          payment_cleared_at: string | null;
          payment_cleared_by: string | null;
          payment_method: string | null;
          payment_reference: string | null;
          handover_status: "PENDING" | "AUTHORIZED" | "RELEASED";
          handover_authorized_at: string | null;
          handover_authorized_by: string | null;
          handover_released_at: string | null;
          handover_released_by: string | null;
          handover_notes: string | null;
          farmer_collection_confirmed: boolean;
          farmer_collection_confirmed_at: string | null;
          delivery_mode: "DOORSTEP" | "WORKSHOP_DROPOFF";
          is_immobile: boolean;
          drop_off_receipt_number: string | null;
          dropped_off_at: string | null;
          dropped_off_by: string | null;
          request_type: "BREAKDOWN" | "PREVENTIVE";
          preventive_package_id: string | null;
          preventive_alert_id: string | null;
        };
        Insert: {
          assessment?: Json;
          cancellation_admin_response?: string | null;
          cancellation_note?: string | null;
          cancellation_previous_status?: Database["public"]["Enums"]["repair_status"] | null;
          cancellation_reason?: string | null;
          cancellation_requested_at?: string | null;
          cancellation_requested_by?: string | null;
          clarification_note?: string | null;
          completion_details?: Json | null;
          created_at?: string;
          declined_by?: string[];
          description?: string;
          equipment_id: string;
          farmer_id: string;
          id?: string;
          is_testing?: boolean;
          job_number: string;
          location: string;
          parts_hold?: Json | null;
          photos?: string[];
          status?: Database["public"]["Enums"]["repair_status"];
          status_since?: string;
          symptoms?: string[];
          technician_id?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          facility_id?: string | null;
          load_test_passed?: boolean | null;
          load_test_notes?: string | null;
          load_tested_at?: string | null;
          load_tested_by?: string | null;
          payment_cleared_at?: string | null;
          payment_cleared_by?: string | null;
          payment_method?: string | null;
          payment_reference?: string | null;
          handover_status?: "PENDING" | "AUTHORIZED" | "RELEASED";
          handover_authorized_at?: string | null;
          handover_authorized_by?: string | null;
          handover_released_at?: string | null;
          handover_released_by?: string | null;
          handover_notes?: string | null;
          farmer_collection_confirmed?: boolean;
          farmer_collection_confirmed_at?: string | null;
          delivery_mode?: "DOORSTEP" | "WORKSHOP_DROPOFF";
          is_immobile?: boolean;
          drop_off_receipt_number?: string | null;
          dropped_off_at?: string | null;
          dropped_off_by?: string | null;
          request_type?: "BREAKDOWN" | "PREVENTIVE";
          preventive_package_id?: string | null;
          preventive_alert_id?: string | null;
        };
        Update: {
          assessment?: Json;
          cancellation_admin_response?: string | null;
          cancellation_note?: string | null;
          cancellation_previous_status?: Database["public"]["Enums"]["repair_status"] | null;
          cancellation_reason?: string | null;
          cancellation_requested_at?: string | null;
          cancellation_requested_by?: string | null;
          clarification_note?: string | null;
          completion_details?: Json | null;
          created_at?: string;
          declined_by?: string[];
          description?: string;
          equipment_id?: string;
          farmer_id?: string;
          id?: string;
          is_testing?: boolean;
          job_number?: string;
          location?: string;
          parts_hold?: Json | null;
          photos?: string[];
          status?: Database["public"]["Enums"]["repair_status"];
          status_since?: string;
          symptoms?: string[];
          technician_id?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          facility_id?: string | null;
          load_test_passed?: boolean | null;
          load_test_notes?: string | null;
          load_tested_at?: string | null;
          load_tested_by?: string | null;
          payment_cleared_at?: string | null;
          payment_cleared_by?: string | null;
          payment_method?: string | null;
          payment_reference?: string | null;
          handover_status?: "PENDING" | "AUTHORIZED" | "RELEASED";
          handover_authorized_at?: string | null;
          handover_authorized_by?: string | null;
          handover_released_at?: string | null;
          handover_released_by?: string | null;
          handover_notes?: string | null;
          farmer_collection_confirmed?: boolean;
          farmer_collection_confirmed_at?: string | null;
          delivery_mode?: "DOORSTEP" | "WORKSHOP_DROPOFF";
          is_immobile?: boolean;
          drop_off_receipt_number?: string | null;
          dropped_off_at?: string | null;
          dropped_off_by?: string | null;
          request_type?: "BREAKDOWN" | "PREVENTIVE";
          preventive_package_id?: string | null;
          preventive_alert_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "repair_requests_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_requests_farmer_id_fkey";
            columns: ["farmer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_requests_preventive_alert_id_fkey";
            columns: ["preventive_alert_id"];
            isOneToOne: false;
            referencedRelation: "preventive_alert_states";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_requests_preventive_package_id_fkey";
            columns: ["preventive_package_id"];
            isOneToOne: false;
            referencedRelation: "preventive_service_packages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_requests_technician_id_fkey";
            columns: ["technician_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      repair_timeline: {
        Row: {
          created_at: string;
          created_by_id: string | null;
          created_by_role: string;
          id: string;
          note: string | null;
          repair_request_id: string;
          status: string;
        };
        Insert: {
          created_at?: string;
          created_by_id?: string | null;
          created_by_role: string;
          id?: string;
          note?: string | null;
          repair_request_id: string;
          status: string;
        };
        Update: {
          created_at?: string;
          created_by_id?: string | null;
          created_by_role?: string;
          id?: string;
          note?: string | null;
          repair_request_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "repair_timeline_created_by_id_fkey";
            columns: ["created_by_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_timeline_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      service_history: {
        Row: {
          created_at: string;
          demo_code: string | null;
          downtime_hours: number;
          equipment_id: string;
          id: string;
          invoice_reference: string;
          issue_description: string;
          labour_cost: number;
          maintenance_advice: string | null;
          operating_hours: number;
          parts_replaced: string[];
          repair_request_id: string | null;
          service_date: string;
          service_type: string;
          technician_name: string;
          technician_notes: string | null;
          total_cost: number;
          workshop_name: string;
        };
        Insert: {
          created_at?: string;
          demo_code?: string | null;
          downtime_hours?: number;
          equipment_id: string;
          id?: string;
          invoice_reference: string;
          issue_description: string;
          labour_cost?: number;
          maintenance_advice?: string | null;
          operating_hours?: number;
          parts_replaced?: string[];
          repair_request_id?: string | null;
          service_date?: string;
          service_type: string;
          technician_name: string;
          technician_notes?: string | null;
          total_cost?: number;
          workshop_name: string;
        };
        Update: {
          created_at?: string;
          demo_code?: string | null;
          downtime_hours?: number;
          equipment_id?: string;
          id?: string;
          invoice_reference?: string;
          issue_description?: string;
          labour_cost?: number;
          maintenance_advice?: string | null;
          operating_hours?: number;
          parts_replaced?: string[];
          repair_request_id?: string | null;
          service_date?: string;
          service_type?: string;
          technician_name?: string;
          technician_notes?: string | null;
          total_cost?: number;
          workshop_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_history_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_history_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      technician_profiles: {
        Row: {
          bio: string | null;
          brands: string[];
          created_at: string;
          distance_km: number;
          eta_minutes: number;
          id: string;
          is_available: boolean;
          is_verified: boolean;
          jobs_completed: number;
          phone: string | null;
          profile_id: string;
          rating: number | null;
          skills: string[];
          updated_at: string;
          workshop_name: string;
          kyc_verified: boolean;
          kyc_verified_at: string | null;
          kyc_verified_by: string | null;
          kyc_document_type: string | null;
          kyc_masked_id: string | null;
          kyc_remarks: string | null;
          ai_suggested_skills: Json | null;
          verified_skills: Json | null;
          review_count: number | null;
          primary_facility_id: string | null;
        };
        Insert: {
          bio?: string | null;
          brands?: string[];
          created_at?: string;
          distance_km?: number;
          eta_minutes?: number;
          id?: string;
          is_available?: boolean;
          is_verified?: boolean;
          jobs_completed?: number;
          phone?: string | null;
          profile_id: string;
          rating?: number | null;
          skills?: string[];
          updated_at?: string;
          workshop_name: string;
          kyc_verified?: boolean;
          kyc_verified_at?: string | null;
          kyc_verified_by?: string | null;
          kyc_document_type?: string | null;
          kyc_masked_id?: string | null;
          kyc_remarks?: string | null;
          ai_suggested_skills?: Json | null;
          verified_skills?: Json | null;
          review_count?: number | null;
          primary_facility_id?: string | null;
        };
        Update: {
          bio?: string | null;
          brands?: string[];
          created_at?: string;
          distance_km?: number;
          eta_minutes?: number;
          id?: string;
          is_available?: boolean;
          is_verified?: boolean;
          jobs_completed?: number;
          phone?: string | null;
          profile_id?: string;
          rating?: number | null;
          skills?: string[];
          updated_at?: string;
          workshop_name?: string;
          kyc_verified?: boolean;
          kyc_verified_at?: string | null;
          kyc_verified_by?: string | null;
          kyc_document_type?: string | null;
          kyc_masked_id?: string | null;
          kyc_remarks?: string | null;
          ai_suggested_skills?: Json | null;
          verified_skills?: Json | null;
          review_count?: number | null;
          primary_facility_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "technician_profiles_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      repair_facilities: {
        Row: {
          id: string;
          name: string;
          owner_profile_id: string;
          phone: string;
          email: string | null;
          address: string;
          village: string;
          tahsil: string;
          latitude: number;
          longitude: number;
          max_equipment_capacity: number;
          drop_off_approved: boolean;
          drop_off_approved_at: string | null;
          drop_off_approved_by: string | null;
          is_active: boolean;
          operating_hours: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          owner_profile_id: string;
          phone: string;
          email?: string | null;
          address: string;
          village: string;
          tahsil: string;
          latitude: number;
          longitude: number;
          max_equipment_capacity?: number;
          drop_off_approved?: boolean;
          drop_off_approved_at?: string | null;
          drop_off_approved_by?: string | null;
          is_active?: boolean;
          operating_hours?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          owner_profile_id?: string;
          phone?: string;
          email?: string | null;
          address?: string;
          village?: string;
          tahsil?: string;
          latitude?: number;
          longitude?: number;
          max_equipment_capacity?: number;
          drop_off_approved?: boolean;
          drop_off_approved_at?: string | null;
          drop_off_approved_by?: string | null;
          is_active?: boolean;
          operating_hours?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "repair_facilities_owner_profile_id_fkey";
            columns: ["owner_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      facility_memberships: {
        Row: {
          id: string;
          facility_id: string;
          technician_profile_id: string;
          role: "OWNER" | "MANAGER" | "TECHNICIAN";
          status: "ACTIVE" | "INVITED" | "SUSPENDED" | "RESIGNED";
          joined_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          facility_id: string;
          technician_profile_id: string;
          role?: "OWNER" | "MANAGER" | "TECHNICIAN";
          status?: "ACTIVE" | "INVITED" | "SUSPENDED" | "RESIGNED";
          joined_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          facility_id?: string;
          technician_profile_id?: string;
          role?: "OWNER" | "MANAGER" | "TECHNICIAN";
          status?: "ACTIVE" | "INVITED" | "SUSPENDED" | "RESIGNED";
          joined_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "facility_memberships_facility_id_fkey";
            columns: ["facility_id"];
            isOneToOne: false;
            referencedRelation: "repair_facilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "facility_memberships_technician_profile_id_fkey";
            columns: ["technician_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      facility_bay_reservations: {
        Row: {
          id: string;
          facility_id: string;
          repair_request_id: string;
          farmer_profile_id: string;
          status: "RESERVED" | "CLAIMED" | "EXPIRED" | "RELEASED" | "CANCELLED";
          reserved_at: string;
          expires_at: string;
          renewal_count: number;
          renewed_at: string | null;
          renewed_by: string | null;
          renewal_notes: string | null;
          claimed_at: string | null;
          released_at: string | null;
          priority_original_reserved_at: string;
          notes?: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          facility_id: string;
          repair_request_id: string;
          farmer_profile_id: string;
          status?: "RESERVED" | "CLAIMED" | "EXPIRED" | "RELEASED" | "CANCELLED";
          reserved_at?: string;
          expires_at: string;
          renewal_count?: number;
          renewed_at?: string | null;
          renewed_by?: string | null;
          renewal_notes?: string | null;
          claimed_at?: string | null;
          released_at?: string | null;
          priority_original_reserved_at?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          facility_id?: string;
          repair_request_id?: string;
          farmer_profile_id?: string;
          status?: "RESERVED" | "CLAIMED" | "EXPIRED" | "RELEASED" | "CANCELLED";
          reserved_at?: string;
          expires_at?: string;
          renewal_count?: number;
          renewed_at?: string | null;
          renewed_by?: string | null;
          renewal_notes?: string | null;
          claimed_at?: string | null;
          released_at?: string | null;
          priority_original_reserved_at?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "facility_bay_reservations_facility_id_fkey";
            columns: ["facility_id"];
            isOneToOne: false;
            referencedRelation: "repair_facilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "facility_bay_reservations_farmer_profile_id_fkey";
            columns: ["farmer_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "facility_bay_reservations_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      repair_assignment_history: {
        Row: {
          id: string;
          repair_request_id: string;
          previous_technician_id: string | null;
          assigned_technician_id: string;
          assigned_by: string;
          assigned_by_role: string;
          assignment_type: "DISPATCH" | "REASSIGNMENT";
          reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          repair_request_id: string;
          previous_technician_id?: string | null;
          assigned_technician_id: string;
          assigned_by: string;
          assigned_by_role: string;
          assignment_type: "DISPATCH" | "REASSIGNMENT";
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          repair_request_id?: string;
          previous_technician_id?: string | null;
          assigned_technician_id?: string;
          assigned_by?: string;
          assigned_by_role?: string;
          assignment_type?: "DISPATCH" | "REASSIGNMENT";
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "repair_assignment_history_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_assignment_history_previous_technician_id_fkey";
            columns: ["previous_technician_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_assignment_history_assigned_technician_id_fkey";
            columns: ["assigned_technician_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_assignment_history_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      technician_reviews: {
        Row: {
          id: string;
          repair_id: string;
          service_history_id: string;
          farmer_profile_id: string;
          technician_profile_id: string;
          facility_id: string | null;
          rating: number;
          comment: string | null;
          timeliness_rating: number | null;
          quality_rating: number | null;
          is_published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          repair_id: string;
          service_history_id: string;
          farmer_profile_id: string;
          technician_profile_id: string;
          facility_id?: string | null;
          rating: number;
          comment?: string | null;
          timeliness_rating?: number | null;
          quality_rating?: number | null;
          is_published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          repair_id?: string;
          service_history_id?: string;
          farmer_profile_id?: string;
          technician_profile_id?: string;
          facility_id?: string | null;
          rating?: number;
          comment?: string | null;
          timeliness_rating?: number | null;
          quality_rating?: number | null;
          is_published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "technician_reviews_repair_id_fkey";
            columns: ["repair_id"];
            isOneToOne: true;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "technician_reviews_service_history_id_fkey";
            columns: ["service_history_id"];
            isOneToOne: false;
            referencedRelation: "service_history";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "technician_reviews_farmer_profile_id_fkey";
            columns: ["farmer_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "technician_reviews_technician_profile_id_fkey";
            columns: ["technician_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "technician_reviews_facility_id_fkey";
            columns: ["facility_id"];
            isOneToOne: false;
            referencedRelation: "repair_facilities";
            referencedColumns: ["id"];
          },
        ];
      };
      service_centre_parts: {
        Row: {
          category: string;
          compatible_models: string[];
          created_at: string;
          id: string;
          location: string | null;
          name: string;
          part_number: string;
          service_centre_id: string | null;
          spec: string | null;
          stock_quantity: number;
          unit_price: number;
          updated_at: string;
        };
        Insert: {
          category?: string;
          compatible_models?: string[];
          created_at?: string;
          id?: string;
          location?: string | null;
          name: string;
          part_number: string;
          service_centre_id?: string | null;
          spec?: string | null;
          stock_quantity?: number;
          unit_price?: number;
          updated_at?: string;
        };
        Update: {
          category?: string;
          compatible_models?: string[];
          created_at?: string;
          id?: string;
          location?: string | null;
          name?: string;
          part_number?: string;
          service_centre_id?: string | null;
          spec?: string | null;
          stock_quantity?: number;
          unit_price?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      service_centre_part_requests: {
        Row: {
          created_at: string;
          estimated_arrival_at: string | null;
          eta_updated_by: string | null;
          eta_updated_at: string | null;
          handed_off_at: string | null;
          handed_off_by: string | null;
          id: string;
          notes: string | null;
          part_id: string;
          quantity: number;
          repair_request_id: string;
          requested_by: string;
          status: "PENDING" | "HANDED_OFF" | "CANCELLED";
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          estimated_arrival_at?: string | null;
          eta_updated_by?: string | null;
          eta_updated_at?: string | null;
          handed_off_at?: string | null;
          handed_off_by?: string | null;
          id?: string;
          notes?: string | null;
          part_id: string;
          quantity?: number;
          repair_request_id: string;
          requested_by: string;
          status?: "PENDING" | "HANDED_OFF" | "CANCELLED";
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          estimated_arrival_at?: string | null;
          eta_updated_by?: string | null;
          eta_updated_at?: string | null;
          handed_off_at?: string | null;
          handed_off_by?: string | null;
          id?: string;
          notes?: string | null;
          part_id?: string;
          quantity?: number;
          repair_request_id?: string;
          requested_by?: string;
          status?: "PENDING" | "HANDED_OFF" | "CANCELLED";
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_centre_part_requests_part_id_fkey";
            columns: ["part_id"];
            isOneToOne: false;
            referencedRelation: "service_centre_parts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_centre_part_requests_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_centre_part_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_centre_part_requests_handed_off_by_fkey";
            columns: ["handed_off_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      service_centre_stock_audit: {
        Row: {
          change_quantity: number;
          changed_by: string;
          created_at: string;
          id: string;
          movement_type: "RECEIVED" | "ISSUED_TO_REPAIR" | "RETURNED" | "ADJUSTMENT";
          new_stock: number;
          notes: string | null;
          part_id: string;
          part_request_id: string | null;
          previous_stock: number;
          quote_id: string | null;
          quote_item_id: string | null;
          reason: string;
          repair_request_id: string | null;
          total_value: number | null;
          unit_price: number | null;
        };
        Insert: {
          change_quantity: number;
          changed_by: string;
          created_at?: string;
          id?: string;
          movement_type?: "RECEIVED" | "ISSUED_TO_REPAIR" | "RETURNED" | "ADJUSTMENT";
          new_stock: number;
          notes?: string | null;
          part_id: string;
          part_request_id?: string | null;
          previous_stock: number;
          quote_id?: string | null;
          quote_item_id?: string | null;
          reason: string;
          repair_request_id?: string | null;
          total_value?: number | null;
          unit_price?: number | null;
        };
        Update: {
          change_quantity?: number;
          changed_by?: string;
          created_at?: string;
          id?: string;
          movement_type?: "RECEIVED" | "ISSUED_TO_REPAIR" | "RETURNED" | "ADJUSTMENT";
          new_stock?: number;
          notes?: string | null;
          part_id?: string;
          part_request_id?: string | null;
          previous_stock?: number;
          quote_id?: string | null;
          quote_item_id?: string | null;
          reason?: string;
          repair_request_id?: string | null;
          total_value?: number | null;
          unit_price?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "service_centre_stock_audit_part_id_fkey";
            columns: ["part_id"];
            isOneToOne: false;
            referencedRelation: "service_centre_parts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_centre_stock_audit_changed_by_fkey";
            columns: ["changed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };

      service_centre_part_sales: {
        Row: {
          created_at: string;
          id: string;
          movement_audit_id: string | null;
          notes: string | null;
          part_id: string;
          part_request_id: string | null;
          quantity: number;
          quote_id: string;
          quote_item_id: string | null;
          recorded_by: string;
          repair_request_id: string;
          sold_at: string;
          total_amount: number;
          unit_price: number;
        };
        Insert: {
          created_at?: string;
          id?: string;
          movement_audit_id?: string | null;
          notes?: string | null;
          part_id: string;
          part_request_id?: string | null;
          quantity: number;
          quote_id: string;
          quote_item_id?: string | null;
          recorded_by: string;
          repair_request_id: string;
          sold_at?: string;
          total_amount: number;
          unit_price: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          movement_audit_id?: string | null;
          notes?: string | null;
          part_id?: string;
          part_request_id?: string | null;
          quantity?: number;
          quote_id?: string;
          quote_item_id?: string | null;
          recorded_by?: string;
          repair_request_id?: string;
          sold_at?: string;
          total_amount?: number;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "service_centre_part_sales_part_id_fkey";
            columns: ["part_id"];
            isOneToOne: false;
            referencedRelation: "service_centre_parts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_centre_part_sales_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_centre_part_sales_quote_id_fkey";
            columns: ["quote_id"];
            isOneToOne: false;
            referencedRelation: "quotes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_centre_part_sales_recorded_by_fkey";
            columns: ["recorded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      external_maintenance_logs: {
        Row: {
          created_at: string;
          equipment_id: string;
          farmer_id: string;
          id: string;
          meter_hours_at_service: number;
          meter_sync_status: string;
          provider_note: string | null;
          rule_id: string | null;
          service_date: string;
          verification_status: string;
          work_summary: string;
        };
        Insert: {
          created_at?: string;
          equipment_id: string;
          farmer_id: string;
          id?: string;
          meter_hours_at_service: number;
          meter_sync_status: string;
          provider_note?: string | null;
          rule_id?: string | null;
          service_date: string;
          verification_status?: string;
          work_summary: string;
        };
        Update: {
          created_at?: string;
          equipment_id?: string;
          farmer_id?: string;
          id?: string;
          meter_hours_at_service?: number;
          meter_sync_status?: string;
          provider_note?: string | null;
          rule_id?: string | null;
          service_date?: string;
          verification_status?: string;
          work_summary?: string;
        };
        Relationships: [
          {
            foreignKeyName: "external_maintenance_logs_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "external_maintenance_logs_farmer_id_fkey";
            columns: ["farmer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "external_maintenance_logs_rule_id_fkey";
            columns: ["rule_id"];
            isOneToOne: false;
            referencedRelation: "preventive_maintenance_rules";
            referencedColumns: ["id"];
          },
        ];
      };
      preventive_alert_states: {
        Row: {
          anchor_external_log_id: string | null;
          anchor_service_history_id: string | null;
          anchor_source: string;
          carried_elapsed_hours: number;
          created_at: string;
          cycle_anchor_date: string;
          cycle_anchor_hours: number;
          equipment_id: string;
          farmer_id: string;
          id: string;
          last_evaluated_at: string;
          last_notified_severity: string | null;
          linked_repair_request_id: string | null;
          resolved_at: string | null;
          rule_id: string;
          snooze_note: string | null;
          snoozed_until: string | null;
          status: string;
          target_date: string | null;
          target_hours: number | null;
          updated_at: string;
        };
        Insert: {
          anchor_external_log_id?: string | null;
          anchor_service_history_id?: string | null;
          anchor_source?: string;
          carried_elapsed_hours?: number;
          created_at?: string;
          cycle_anchor_date: string;
          cycle_anchor_hours: number;
          equipment_id: string;
          farmer_id: string;
          id?: string;
          last_evaluated_at?: string;
          last_notified_severity?: string | null;
          linked_repair_request_id?: string | null;
          resolved_at?: string | null;
          rule_id: string;
          snooze_note?: string | null;
          snoozed_until?: string | null;
          status: string;
          target_date?: string | null;
          target_hours?: number | null;
          updated_at?: string;
        };
        Update: {
          anchor_external_log_id?: string | null;
          anchor_service_history_id?: string | null;
          anchor_source?: string;
          carried_elapsed_hours?: number;
          created_at?: string;
          cycle_anchor_date?: string;
          cycle_anchor_hours?: number;
          equipment_id?: string;
          farmer_id?: string;
          id?: string;
          last_evaluated_at?: string;
          last_notified_severity?: string | null;
          linked_repair_request_id?: string | null;
          resolved_at?: string | null;
          rule_id?: string;
          snooze_note?: string | null;
          snoozed_until?: string | null;
          status?: string;
          target_date?: string | null;
          target_hours?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "preventive_alert_states_anchor_external_log_id_fkey";
            columns: ["anchor_external_log_id"];
            isOneToOne: false;
            referencedRelation: "external_maintenance_logs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "preventive_alert_states_anchor_service_history_id_fkey";
            columns: ["anchor_service_history_id"];
            isOneToOne: false;
            referencedRelation: "service_history";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "preventive_alert_states_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "preventive_alert_states_farmer_id_fkey";
            columns: ["farmer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "preventive_alert_states_linked_repair_request_id_fkey";
            columns: ["linked_repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "preventive_alert_states_rule_id_fkey";
            columns: ["rule_id"];
            isOneToOne: false;
            referencedRelation: "preventive_maintenance_rules";
            referencedColumns: ["id"];
          },
        ];
      };
      preventive_maintenance_rules: {
        Row: {
          action_summary_en: string;
          created_at: string;
          due_soon_days: number | null;
          due_soon_hours: number | null;
          i18n_key: string;
          id: string;
          interval_hours: number | null;
          is_active: boolean;
          maintenance_profile: string;
          max_days_fallback: number | null;
          overdue_grace_days: number | null;
          overdue_grace_hours: number | null;
          rule_code: string;
          season_affinity: string | null;
          sort_order: number;
          source_reference: string;
          source_verified: boolean;
          title_en: string;
          updated_at: string;
        };
        Insert: {
          action_summary_en: string;
          created_at?: string;
          due_soon_days?: number | null;
          due_soon_hours?: number | null;
          i18n_key: string;
          id?: string;
          interval_hours?: number | null;
          is_active?: boolean;
          maintenance_profile: string;
          max_days_fallback?: number | null;
          overdue_grace_days?: number | null;
          overdue_grace_hours?: number | null;
          rule_code: string;
          season_affinity?: string | null;
          sort_order?: number;
          source_reference: string;
          source_verified?: boolean;
          title_en: string;
          updated_at?: string;
        };
        Update: {
          action_summary_en?: string;
          created_at?: string;
          due_soon_days?: number | null;
          due_soon_hours?: number | null;
          i18n_key?: string;
          id?: string;
          interval_hours?: number | null;
          is_active?: boolean;
          maintenance_profile?: string;
          max_days_fallback?: number | null;
          overdue_grace_days?: number | null;
          overdue_grace_hours?: number | null;
          rule_code?: string;
          season_affinity?: string | null;
          sort_order?: number;
          source_reference?: string;
          source_verified?: boolean;
          title_en?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      preventive_service_packages: {
        Row: {
          checklist_template: Json;
          covered_rule_ids: string[];
          created_at: string;
          description_en: string;
          estimated_turnaround_label: string;
          i18n_key: string;
          id: string;
          is_active: boolean;
          maintenance_profile: string;
          package_code: string;
          requires_quote: boolean;
          rule_id: string | null;
          scope_items: Json;
          season_tag: string | null;
          sort_order: number;
          title_en: string;
          updated_at: string;
        };
        Insert: {
          checklist_template?: Json;
          covered_rule_ids: string[];
          created_at?: string;
          description_en?: string;
          estimated_turnaround_label: string;
          i18n_key: string;
          id?: string;
          is_active?: boolean;
          maintenance_profile: string;
          package_code: string;
          requires_quote?: boolean;
          rule_id?: string | null;
          scope_items?: Json;
          season_tag?: string | null;
          sort_order?: number;
          title_en: string;
          updated_at?: string;
        };
        Update: {
          checklist_template?: Json;
          covered_rule_ids?: string[];
          created_at?: string;
          description_en?: string;
          estimated_turnaround_label?: string;
          i18n_key?: string;
          id?: string;
          is_active?: boolean;
          maintenance_profile?: string;
          package_code?: string;
          requires_quote?: boolean;
          rule_id?: string | null;
          scope_items?: Json;
          season_tag?: string | null;
          sort_order?: number;
          title_en?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "preventive_service_packages_rule_id_fkey";
            columns: ["rule_id"];
            isOneToOne: false;
            referencedRelation: "preventive_maintenance_rules";
            referencedColumns: ["id"];
          },
        ];
      };
      checklist_templates: {
        Row: {
          created_at: string;
          i18n_key: string;
          id: string;
          is_active: boolean;
          items: Json;
          maintenance_profile: string;
          request_type: string;
          sort_order: number;
          source_reference: string;
          source_verified: boolean;
          template_code: string;
          title_en: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          i18n_key: string;
          id?: string;
          is_active?: boolean;
          items?: Json;
          maintenance_profile: string;
          request_type?: string;
          sort_order?: number;
          source_reference: string;
          source_verified?: boolean;
          template_code: string;
          title_en: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          i18n_key?: string;
          id?: string;
          is_active?: boolean;
          items?: Json;
          maintenance_profile?: string;
          request_type?: string;
          sort_order?: number;
          source_reference?: string;
          source_verified?: boolean;
          template_code?: string;
          title_en?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      repair_checklist_items: {
        Row: {
          category: string;
          created_at: string;
          id: string;
          is_required: boolean;
          item_key: string;
          label: string;
          last_client_mutation_id: string | null;
          notes: string | null;
          repair_request_id: string;
          sort_order: number;
          state: string;
          template_id: string | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          category: string;
          created_at?: string;
          id?: string;
          is_required?: boolean;
          item_key: string;
          label: string;
          last_client_mutation_id?: string | null;
          notes?: string | null;
          repair_request_id: string;
          sort_order?: number;
          state?: string;
          template_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          category?: string;
          created_at?: string;
          id?: string;
          is_required?: boolean;
          item_key?: string;
          label?: string;
          last_client_mutation_id?: string | null;
          notes?: string | null;
          repair_request_id?: string;
          sort_order?: number;
          state?: string;
          template_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "repair_checklist_items_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_checklist_items_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "checklist_templates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "repair_checklist_items_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      offline_mutation_receipts: {
        Row: {
          actor_profile_id: string;
          applied_at: string;
          client_mutation_id: string;
          client_recorded_at: string | null;
          conflict_code: string | null;
          created_at: string;
          id: string;
          mutation_type: string;
          outcome: string;
          repair_request_id: string;
          result_payload: Json;
          server_snapshot: Json | null;
          target_record_id: string | null;
        };
        Insert: {
          actor_profile_id: string;
          applied_at?: string;
          client_mutation_id: string;
          client_recorded_at?: string | null;
          conflict_code?: string | null;
          created_at?: string;
          id?: string;
          mutation_type: string;
          outcome: string;
          repair_request_id: string;
          result_payload?: Json;
          server_snapshot?: Json | null;
          target_record_id?: string | null;
        };
        Update: {
          actor_profile_id?: string;
          applied_at?: string;
          client_mutation_id?: string;
          client_recorded_at?: string | null;
          conflict_code?: string | null;
          created_at?: string;
          id?: string;
          mutation_type?: string;
          outcome?: string;
          repair_request_id?: string;
          result_payload?: Json;
          server_snapshot?: Json | null;
          target_record_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "offline_mutation_receipts_actor_profile_id_fkey";
            columns: ["actor_profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offline_mutation_receipts_repair_request_id_fkey";
            columns: ["repair_request_id"];
            isOneToOne: false;
            referencedRelation: "repair_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      vidarbha_crop_advisories: {
        Row: {
          advisory_code: string;
          agronomic_reference: string;
          agronomic_validated: boolean;
          applicable_crops: string[];
          core_peak_month: number | null;
          created_at: string;
          end_month: number;
          i18n_key: string;
          id: string;
          is_active: boolean;
          maintenance_profile: string;
          priority: number;
          season_window: string;
          start_month: number;
          summary_en: string;
          title_en: string;
          updated_at: string;
        };
        Insert: {
          advisory_code: string;
          agronomic_reference: string;
          agronomic_validated?: boolean;
          applicable_crops?: string[];
          core_peak_month?: number | null;
          created_at?: string;
          end_month: number;
          i18n_key: string;
          id?: string;
          is_active?: boolean;
          maintenance_profile: string;
          priority?: number;
          season_window: string;
          start_month: number;
          summary_en: string;
          title_en: string;
          updated_at?: string;
        };
        Update: {
          advisory_code?: string;
          agronomic_reference?: string;
          agronomic_validated?: boolean;
          applicable_crops?: string[];
          core_peak_month?: number | null;
          created_at?: string;
          end_month?: number;
          i18n_key?: string;
          id?: string;
          is_active?: boolean;
          maintenance_profile?: string;
          priority?: number;
          season_window?: string;
          start_month?: number;
          summary_en?: string;
          title_en?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      check_table_rls: {
        Args: never;
        Returns: {
          policy_count: number;
          rls_enabled: boolean;
          table_name: string;
        }[];
      };
      current_clerk_id: { Args: never; Returns: string };
      current_profile_id: { Args: never; Returns: string };
      current_user_role: {
        Args: never;
        Returns: Database["public"]["Enums"]["user_role"];
      };
      get_session_profile: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          full_name: string;
          id: string;
          is_verified: boolean;
          phone: string | null;
          role: Database["public"]["Enums"]["user_role"];
          updated_at: string;
          village: string | null;
        }[];
      };
      admin_provision_staff: {
        Args: {
          p_email: string;
          p_full_name: string;
          p_phone?: string | null;
          p_role: Database["public"]["Enums"]["user_role"];
          p_village?: string | null;
          p_workshop_name?: string | null;
        };
        Returns: string;
      };
      delete_user_account: {
        Args: never;
        Returns: Json;
      };
      get_storage_buckets: {
        Args: never;
        Returns: {
          file_size_limit: number;
          id: string;
          name: string;
          public: boolean;
        }[];
      };
      reset_demo_data: {
        Args: never;
        Returns: Json;
      };
      confirm_service_centre_part_handoff: {
        Args: {
          p_request_id: string;
        };
        Returns: Json;
      };
      receive_service_centre_stock: {
        Args: {
          p_part_id: string;
          p_quantity: number;
          p_reason: string;
        };
        Returns: Json;
      };
      return_service_centre_part: {
        Args: {
          p_repair_request_id: string;
          p_part_id: string;
          p_quantity: number;
          p_reason: string;
        };
        Returns: Json;
      };
      adjust_service_centre_part_stock: {
        Args: {
          p_part_id: string;
          p_change_quantity: number;
          p_reason: string;
        };
        Returns: Json;
      };
      request_service_centre_part: {
        Args: {
          p_repair_request_id: string;
          p_part_id: string;
          p_quantity?: number;
          p_notes?: string;
        };
        Returns: Json;
      };
      update_service_centre_part_request_eta: {
        Args: {
          p_request_id: string;
          p_estimated_arrival_at: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      create_quote_atomic: {
        Args: {
          p_repair_request_id: string;
          p_labour_description: string;
          p_labour_amount: number;
          p_tax_percent: number;
          p_estimated_completion: string;
          p_warranty_terms?: string | null;
          p_items: Json;
        };
        Returns: Json;
      };
      revise_quote_atomic: {
        Args: {
          p_previous_quote_id: string;
          p_repair_request_id: string;
          p_labour_description: string;
          p_labour_amount: number;
          p_tax_percent: number;
          p_estimated_completion: string;
          p_warranty_terms?: string | null;
          p_technician_explanation?: string | null;
          p_items: Json;
        };
        Returns: Json;
      };
      claim_repair_visual_diagnostic: {
        Args: {
          p_repair_request_id: string;
          p_force_rescan?: boolean;
        };
        Returns: Json;
      };
      save_repair_visual_diagnostic: {
        Args: {
          p_repair_request_id: string;
          p_claim_token: string;
          p_executed_by_profile_id: string;
          p_diagnostic_payload: Json;
        };
        Returns: Json;
      };
      finalize_repair_visual_diagnostic_failure: {
        Args: {
          p_repair_request_id: string;
          p_claim_token: string;
          p_error_code: string;
          p_error_message: string;
          p_is_terminal: boolean;
        };
        Returns: Json;
      };
      revoke_repair_visual_consent: {
        Args: {
          p_repair_request_id: string;
        };
        Returns: Json;
      };
      grant_repair_visual_consent: {
        Args: {
          p_repair_request_id: string;
        };
        Returns: Json;
      };
      admin_repair_corrupted_diagnostic: {
        Args: {
          p_repair_request_id: string;
          p_target_status?: string;
        };
        Returns: Json;
      };
      admin_set_technician_verification: {
        Args: {
          p_technician_profile_id: string;
          p_is_verified: boolean;
        };
        Returns: Json;
      };
      get_technician_workshop_profile: {
        Args: {
          p_profile_id?: string | null;
        };
        Returns: Json;
      };
      get_technician_private_profile: {
        Args: {
          p_technician_profile_id: string;
        };
        Returns: Json;
      };
      verify_technician_kyc: {
        Args: {
          p_technician_profile_id: string;
          p_document_type: string;
          p_masked_id: string;
          p_remarks: string;
        };
        Returns: Json;
      };
      approve_technician_skill: {
        Args: {
          p_technician_profile_id: string;
          p_skill: string;
        };
        Returns: Json;
      };
      dismiss_technician_skill: {
        Args: {
          p_technician_profile_id: string;
          p_skill: string;
        };
        Returns: Json;
      };
      close_owned_facility: {
        Args: {
          p_facility_id: string;
        };
        Returns: Json;
      };
      transfer_facility_ownership: {
        Args: {
          p_facility_id: string;
          p_new_owner_profile_id: string;
        };
        Returns: Json;
      };
      invite_technician_to_facility: {
        Args: {
          p_facility_id: string;
          p_technician_phone: string;
          p_role: string;
        };
        Returns: Json;
      };
      accept_facility_invitation: {
        Args: {
          p_membership_id: string;
        };
        Returns: Json;
      };
      reject_facility_invitation: {
        Args: {
          p_membership_id: string;
        };
        Returns: Json;
      };
      revoke_facility_invitation: {
        Args: {
          p_membership_id: string;
        };
        Returns: Json;
      };
      remove_facility_member: {
        Args: {
          p_facility_id: string;
          p_technician_profile_id: string;
        };
        Returns: Json;
      };
      get_facility_management_profile: {
        Args: {
          p_facility_id: string;
        };
        Returns: Json;
      };
      get_facility_handover_location: {
        Args: {
          p_repair_request_id: string;
        };
        Returns: Json;
      };
      record_load_test_signoff: {
        Args: {
          p_repair_request_id: string;
          p_passed: boolean;
          p_notes: string;
        };
        Returns: Json;
      };
      record_offline_payment_clearance: {
        Args: {
          p_repair_request_id: string;
          p_payment_method: string;
          p_payment_reference: string;
        };
        Returns: Json;
      };
      authorize_equipment_handover: {
        Args: {
          p_repair_request_id: string;
          p_authorization_notes: string;
        };
        Returns: Json;
      };
      execute_equipment_handover_release: {
        Args: {
          p_repair_request_id: string;
          p_release_notes: string;
        };
        Returns: Json;
      };
      confirm_farmer_equipment_collection: {
        Args: {
          p_repair_request_id: string;
        };
        Returns: Json;
      };
      get_facility_capacity_breakdown: {
        Args: {
          p_facility_id: string;
        };
        Returns: Json;
      };
      reserve_workshop_bay: {
        Args: {
          p_repair_request_id: string;
          p_facility_id: string;
          p_expiry_interval?: string;
        };
        Returns: Json;
      };
      renew_workshop_bay_reservation: {
        Args: {
          p_reservation_id: string;
          p_extension_interval?: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      release_workshop_bay_reservation: {
        Args: {
          p_repair_request_id: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      execute_workshop_dropoff_checkin: {
        Args: {
          p_repair_request_id: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      release_cancelled_workshop_equipment: {
        Args: {
          p_repair_request_id: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      admin_dispatch_technician: {
        Args: {
          p_repair_request_id: string;
          p_technician_id: string;
          p_reassignment_reason?: string | null;
          p_expected_current_technician_id?: string | null;
        };
        Returns: Database["public"]["Tables"]["repair_requests"]["Row"];
      };
      farmer_request_technician: {
        Args: {
          p_repair_request_id: string;
          p_technician_id: string;
        };
        Returns: Database["public"]["Tables"]["repair_requests"]["Row"];
      };
      get_repair_assignment_history: {
        Args: {
          p_repair_request_id: string;
        };
        Returns: {
          id: string;
          repair_request_id: string;
          previous_technician_id: string | null;
          previous_technician_name: string | null;
          assigned_technician_id: string;
          assigned_technician_name: string;
          assigned_by: string;
          assigned_by_name: string;
          assigned_by_role: string;
          assignment_type: string;
          reason: string | null;
          created_at: string;
        }[];
      };
      record_equipment_hours: {
        Args: {
          p_equipment_id: string;
          p_recorded_hours: number;
          p_repair_request_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      request_equipment_hour_correction: {
        Args: {
          p_equipment_id: string;
          p_proposed_hours: number;
          p_reason: string;
          p_repair_request_id?: string | null;
        };
        Returns: Json;
      };
      review_equipment_hour_correction: {
        Args: {
          p_correction_id: string;
          p_decision: string;
          p_review_note?: string | null;
        };
        Returns: Json;
      };
      admin_moderate_equipment_hours: {
        Args: {
          p_equipment_id: string;
          p_moderated_hours: number;
          p_moderation_category: string;
          p_reason: string;
          p_evidence_reference?: string | null;
        };
        Returns: Json;
      };
      submit_workshop_dropoff_repair: {
        Args: {
          p_equipment_id: string;
          p_facility_id: string;
          p_symptoms: string[];
          p_description: string;
          p_location: string;
          p_photos?: string[];
          p_assessment?: Json;
          p_gps_lat?: number | null;
          p_gps_lng?: number | null;
          p_gps_acc?: number | null;
          p_farmer_id?: string | null;
          p_is_immobile?: boolean;
        };
        Returns: Json;
      };
      create_breakdown_repair_request: {
        Args: {
          p_equipment_id: string;
          p_symptoms: string[];
          p_description?: string;
          p_location?: string;
          p_is_immobile?: boolean;
          p_photos?: string[];
          p_assessment?: Json;
          p_gps_lat?: number | null;
          p_gps_lng?: number | null;
          p_gps_acc?: number | null;
          p_farmer_id?: string | null;
        };
        Returns: Json;
      };
      complete_repair: {
        Args: {
          p_repair_request_id: string;
          p_notes: string;
          p_photo?: string | null;
          p_tested?: boolean;
        };
        Returns: Json;
      };
      cancel_repair_request: {
        Args: {
          p_repair_request_id: string;
          p_reason?: string | null;
          p_note?: string | null;
        };
        Returns: Json;
      };
      approve_repair_cancellation: {
        Args: {
          p_repair_request_id: string;
          p_resolution_note?: string | null;
        };
        Returns: Json;
      };
      decline_repair_request: {
        Args: {
          p_repair_request_id: string;
          p_reason: string;
        };
        Returns: Database["public"]["Tables"]["repair_requests"]["Row"];
      };
      resolve_maintenance_profile: {
        Args: {
          p_equipment_type: Database["public"]["Enums"]["equipment_type"];
          p_maintenance_profile?: string;
        };
        Returns: string;
      };
      evaluate_equipment_maintenance_alerts: {
        Args: {
          p_equipment_id?: string | null;
        };
        Returns: Json;
      };
      snooze_preventive_alert: {
        Args: {
          p_alert_id: string;
          p_snooze_days?: number;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      record_external_maintenance: {
        Args: {
          p_equipment_id: string;
          p_service_date: string;
          p_meter_hours: number;
          p_work_summary: string;
          p_rule_id?: string | null;
          p_provider_note?: string | null;
        };
        Returns: Json;
      };
      get_equipment_vidarbha_advisories: {
        Args: {
          p_equipment_id: string;
          p_reference_date?: string;
        };
        Returns: Database["public"]["Tables"]["vidarbha_crop_advisories"]["Row"][];
      };
      book_preventive_service_package: {
        Args: {
          p_equipment_id: string;
          p_package_id: string;
          p_delivery_mode: "DOORSTEP" | "WORKSHOP_DROPOFF";
          p_facility_id?: string | null;
          p_notes?: string | null;
          p_preventive_alert_id?: string | null;
        };
        Returns: Json;
      };
      seed_repair_checklist: {
        Args: {
          p_repair_request_id: string;
          p_items?: Json | null;
        };
        Returns: Database["public"]["Tables"]["repair_checklist_items"]["Row"][];
      };
      update_repair_checklist_item: {
        Args: {
          p_repair_request_id: string;
          p_item_key: string;
          p_state: string;
          p_notes?: string | null;
          p_expected_version?: number | null;
        };
        Returns: Database["public"]["Tables"]["repair_checklist_items"]["Row"];
      };
      add_custom_checklist_item: {
        Args: {
          p_repair_request_id: string;
          p_category: string;
          p_label: string;
          p_is_required?: boolean;
        };
        Returns: Database["public"]["Tables"]["repair_checklist_items"]["Row"];
      };
      get_repair_checklist: {
        Args: {
          p_repair_request_id: string;
        };
        Returns: Database["public"]["Tables"]["repair_checklist_items"]["Row"][];
      };
      replay_offline_checklist_item: {
        Args: {
          p_client_mutation_id: string;
          p_repair_request_id: string;
          p_item_key: string;
          p_state: string;
          p_notes?: string | null;
          p_expected_version?: number | null;
          p_client_recorded_at?: string | null;
        };
        Returns: Json;
      };
      replay_offline_repair_note: {
        Args: {
          p_client_mutation_id: string;
          p_repair_request_id: string;
          p_note_text: string;
          p_is_internal?: boolean;
          p_client_recorded_at?: string | null;
        };
        Returns: Json;
      };
      prune_old_offline_mutation_receipts: {
        Args: {
          p_retention_days?: number;
        };
        Returns: Json;
      };
      delete_farmer_equipment: {
        Args: {
          p_equipment_id: string;
        };
        Returns: Json;
      };
      amend_farmer_external_maintenance: {
        Args: {
          p_log_id: string;
          p_service_date: string;
          p_meter_hours_at_service: number;
          p_work_summary: string;
          p_rule_id?: string | null;
          p_provider_note?: string | null;
        };
        Returns: Database["public"]["Tables"]["external_maintenance_logs"]["Row"];
      };
      delete_farmer_external_maintenance: {
        Args: {
          p_log_id: string;
        };
        Returns: Json;
      };
      update_technician_self_profile: {
        Args: {
          p_workshop_name: string;
          p_phone: string;
          p_bio?: string | null;
          p_brands?: string[] | null;
          p_skills?: string[] | null;
        };
        Returns: Database["public"]["Tables"]["technician_profiles"]["Row"];
      };
      admin_list_farmers: {
        Args: {
          p_search?: string | null;
        };
        Returns: Json;
      };
      admin_get_farmer_detail: {
        Args: {
          p_farmer_id: string;
        };
        Returns: Json;
      };
      admin_save_preventive_rule: {
        Args: {
          p_id?: string | null;
          p_rule_code?: string | null;
          p_maintenance_profile?: string;
          p_i18n_key?: string | null;
          p_title_en?: string | null;
          p_action_summary_en?: string | null;
          p_interval_hours?: number | null;
          p_max_days_fallback?: number | null;
          p_due_soon_hours?: number | null;
          p_due_soon_days?: number | null;
          p_overdue_grace_hours?: number | null;
          p_overdue_grace_days?: number | null;
          p_season_affinity?: string;
          p_source_reference?: string | null;
          p_source_verified?: boolean;
          p_is_active?: boolean;
          p_sort_order?: number;
        };
        Returns: Database["public"]["Tables"]["preventive_maintenance_rules"]["Row"];
      };
      admin_save_vidarbha_advisory: {
        Args: {
          p_id?: string | null;
          p_advisory_code?: string | null;
          p_season_window?: string;
          p_maintenance_profile?: string;
          p_applicable_crops?: string[];
          p_i18n_key?: string | null;
          p_title_en?: string | null;
          p_summary_en?: string | null;
          p_priority?: number;
          p_agronomic_reference?: string | null;
          p_agronomic_validated?: boolean;
          p_is_active?: boolean;
        };
        Returns: Database["public"]["Tables"]["vidarbha_crop_advisories"]["Row"];
      };
      admin_save_preventive_package: {
        Args: {
          p_id?: string | null;
          p_package_code?: string | null;
          p_maintenance_profile?: string;
          p_rule_id?: string | null;
          p_covered_rule_ids?: string[];
          p_season_tag?: string;
          p_i18n_key?: string | null;
          p_title_en?: string | null;
          p_description_en?: string;
          p_scope_items?: Json;
          p_checklist_template?: Json;
          p_estimated_turnaround_label?: string;
          p_is_active?: boolean;
          p_sort_order?: number;
        };
        Returns: Database["public"]["Tables"]["preventive_service_packages"]["Row"];
      };
      admin_save_checklist_template: {
        Args: {
          p_id?: string | null;
          p_template_code?: string | null;
          p_maintenance_profile?: string;
          p_request_type?: string;
          p_i18n_key?: string | null;
          p_title_en?: string | null;
          p_items?: Json;
          p_source_reference?: string | null;
          p_source_verified?: boolean;
          p_is_active?: boolean;
          p_sort_order?: number;
        };
        Returns: Database["public"]["Tables"]["checklist_templates"]["Row"];
      };
      admin_delete_catalog_item: {
        Args: {
          p_catalog_type: string;
          p_item_id: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      equipment_status: "Operational" | "In Repair" | "Needs Attention";
      equipment_type: "Tractor" | "Harvester" | "Power Tiller" | "Pump" | "Sprayer";
      quote_status: "PENDING" | "APPROVED" | "REVISED" | "REJECTED";
      repair_status:
        | "REQUESTED"
        | "ACCEPTED"
        | "QUOTE_PENDING"
        | "QUOTE_REVISED"
        | "IN_PROGRESS"
        | "WAITING_FOR_PARTS"
        | "COMPLETED"
        | "CANCELLATION_REQUESTED"
        | "CANCELLED";
      user_role: "farmer" | "technician" | "admin";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      equipment_status: ["Operational", "In Repair", "Needs Attention"],
      equipment_type: ["Tractor", "Harvester", "Power Tiller", "Pump", "Sprayer"],
      quote_status: ["PENDING", "APPROVED", "REVISED", "REJECTED"],
      repair_status: [
        "REQUESTED",
        "ACCEPTED",
        "QUOTE_PENDING",
        "QUOTE_REVISED",
        "IN_PROGRESS",
        "WAITING_FOR_PARTS",
        "COMPLETED",
        "CANCELLATION_REQUESTED",
        "CANCELLED",
      ],
      user_role: ["farmer", "technician", "admin"],
    },
  },
} as const;
